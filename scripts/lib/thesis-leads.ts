// Local triage for the ABES "Thèses soutenues" NDJSON export. Keep leads separate
// from advisor-fill and from the public roster. A defense year can differ from a degree year.
import type { Roster } from '../../src/data.ts';
import { namesMatch, nameTokens } from '../../src/identity.ts';
import { hasVietnameseSurnameAndGivenName } from '../name-screen.ts';

type Person = { nom?: string; prenom?: string; idref?: string | null };
type Thesis = {
  status: string;
  nnt: string;
  date_soutenance?: string;
  discipline?: string;
  auteur?: Person;
  auteurs?: Person[];
  directeurs_these?: Person[];
  etablissements_soutenance?: Person[];
};

function identify(p: Person) {
  const name = [p.prenom, p.nom].filter(Boolean).join(' ').trim();
  const idref = p.idref && /^\d{8}[\dX]$/.test(p.idref) ? p.idref : undefined;
  return { name, idref };
}
type Identity = ReturnType<typeof identify>;
type RecordLink = { url: string; year: number; institutions: string[]; discipline?: string };
type AuthorLead = RecordLink & { author: Identity; supervisors: Identity[]; rosterIds: string[] };
type YearReview = RecordLink & {
  author: Identity;
  outsideWindow: { id: string; phdYear: number; phdInstitution?: string }[];
  nearbyIds: string[];
};
type SupervisorLead = Identity & { theses: RecordLink[]; rosterIds: string[] };
const key = (tokens: string[]) => [...tokens].sort().join(' ');

export async function thesisLeads(
  lines: AsyncIterable<string> | string[],
  roster: Roster,
  since: number,
) {
  if (!Number.isInteger(since) || since < 1000 || since > 9999)
    throw new Error('Expected a four-digit year');
  const aliases = roster.map((p) => ({
    person: p,
    tokens: [p.name, p.vietnameseName].filter((s): s is string => !!s).map(nameTokens),
  }));
  const authors = new Map<string, Roster>();
  for (const { person, tokens } of aliases) {
    for (const alias of new Set(tokens.filter((t) => t.length >= 2).map(key))) {
      const rows = authors.get(alias) ?? [];
      rows.push(person);
      authors.set(alias, rows);
    }
  }
  const authorLeads: AuthorLead[] = [];
  const yearReview: YearReview[] = [];
  const supervisors = new Map<string, SupervisorLead>();
  let records = 0;
  let skipped = 0;
  let lineNumber = 0;
  for await (const line of lines) {
    lineNumber++;
    if (!line.trim()) continue;
    let d: Thesis;
    try {
      d = JSON.parse(line);
    } catch {
      throw new Error(`Malformed NDJSON at line ${lineNumber}`);
    }
    if (!d || typeof d.nnt !== 'string' || typeof d.status !== 'string')
      throw new Error(`Expected an ABES thesis at line ${lineNumber}`);
    records++;
    const date = d.date_soutenance;
    const year =
      typeof date === 'string' && /^\d{4}(?:-|$)/.test(date) ? Number(date.slice(0, 4)) : NaN;
    if (
      d.status !== 'soutenue' ||
      !/^\d{4}[A-Z\d]{8}$/.test(d.nnt) ||
      !(year >= 1000 && year <= 9999)
    ) {
      skipped++;
      continue;
    }
    const ref = {
      url: `https://theses.fr/${d.nnt}`,
      year,
      institutions: (d.etablissements_soutenance ?? []).flatMap((p) => (p.nom ? [p.nom] : [])),
      discipline: d.discipline,
    };
    const people = d.auteurs?.length ? d.auteurs : d.auteur ? [d.auteur] : [];
    const students = people.map(identify);
    const heads = (d.directeurs_these ?? [])
      .filter((p) => p.prenom?.trim() && p.nom?.trim())
      .map(identify)
      .filter((p, i, all) => all.findIndex((q) => q.name === p.name && q.idref === p.idref) === i)
      .filter(
        (p) =>
          !students.some(
            (a) =>
              (p.idref && p.idref === a.idref) ||
              key(nameTokens(p.name)) === key(nameTokens(a.name)),
          ),
      );
    for (const author of students) {
      const matches = authors.get(key(nameTokens(author.name)));
      if (!matches) continue;
      // Keep every plausible match, including namesakes with a populated advisor field.
      const nearby: Roster = [];
      // A wrong roster year can hide the correct thesis. Surface distant
      // namesakes separately without treating them as advisor evidence.
      const outsideWindow: YearReview['outsideWindow'] = [];
      for (const p of matches) {
        const { id, phdYear, phdInstitution } = p;
        if (phdYear && Math.abs(year - phdYear) > 2)
          outsideWindow.push({ id, phdYear, phdInstitution });
        else nearby.push(p);
      }
      const nearbyIds = nearby.map((p) => p.id).sort();
      if (outsideWindow.length)
        yearReview.push({
          ...ref,
          author,
          nearbyIds,
          outsideWindow: outsideWindow.sort((a, b) => a.id.localeCompare(b.id)),
        });
      if (nearby.some((p) => !p.phdYear || !p.phdInstitution || !p.phdAdvisors?.length))
        authorLeads.push({
          ...ref,
          author,
          supervisors: heads,
          rosterIds: nearbyIds,
        });
    }
    if (year < since) continue;
    for (const head of heads) {
      if (!hasVietnameseSurnameAndGivenName(head.name)) continue;
      // Without an authority ID, homonyms at separate defenses stay separate.
      const id = JSON.stringify([head.idref ?? d.nnt, head.name]);
      let lead = supervisors.get(id);
      if (!lead) {
        const name = nameTokens(head.name);
        const rosterIds = aliases
          .filter((a) => a.tokens.some((t) => namesMatch(t, name)))
          .map((a) => a.person.id)
          .sort();
        lead = { ...head, rosterIds, theses: [] };
        supervisors.set(id, lead);
      }
      if (!lead.theses.some((t) => t.url === ref.url)) lead.theses.push(ref);
    }
  }
  if (!records) throw new Error('Empty thesis archive');
  const recent = (a: RecordLink, b: RecordLink) => b.year - a.year || a.url.localeCompare(b.url);
  const supervisorLeads = [...supervisors.values()];
  for (const lead of supervisorLeads) lead.theses.sort(recent);
  supervisorLeads.sort((a, b) => recent(a.theses[0], b.theses[0]) || a.name.localeCompare(b.name));
  return {
    reviewOnly: true,
    since,
    records,
    skipped,
    authorLeads: authorLeads.sort(recent),
    yearReview: yearReview.sort(recent),
    supervisorLeads,
  };
}
