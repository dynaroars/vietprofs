import './style.css';
import './submit.css';
import { renderSeeAlso } from './see-also.ts';
import {
  displayName,
  FIELDS,
  fieldOf,
  INSTITUTION_TYPES,
  institutionTypeOf,
  loadRoster,
  personPath,
  RANKS,
  TRACKS,
  type RosterEntry,
} from './data.ts';
import { isRequestableField, REQUESTABLE_FIELDS } from './missing-fields.ts';
import {
  isDirectionalRelationship,
  RELATIONSHIP_LABELS,
  SYMMETRIC_TYPE_MIN_WORKS,
  type RelationshipType,
} from './relationships.ts';
import { escapeHtml, showToast, stripDiacritics } from './utils.ts';

const SUBMISSION_EMAIL = 'root@roars.dev';
const GITHUB_REPO = 'dynaroars/vietprofs';
const app = document.getElementById('app');

// The submit form uses HTMLFormElement's legacy named-item access (`form.profileUrl`) for every
// field, which the DOM lib types don't model — each name comes from this form's own markup, not
// a fixed HTML API. This alias documents that the value is genuinely dynamic rather than letting
// it default to an unannotated (and therefore implicit) any.
type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
// Omit 'name' because this form has a field named "name" (the person's name) that would
// otherwise collide with HTMLFormElement's own reserved `name` attribute (the form element's own
// name) and win out over the index signature below.
type SubmitForm = Omit<HTMLFormElement, 'name'> & Record<string, FormField | undefined>;

// The draft a visitor builds in the form before it's emailed/filed as an issue. It mirrors
// RosterEntry's field names where they overlap (see FIELD_LABELS below), but is a maintainer lead
// rather than a validated roster record: `field` is the broad-field dropdown value rather than a
// derived fact, and required vs. optional differs from RosterEntry (e.g. `profileUrl` is required here for a new entry).
interface SubmissionDraft {
  name: string;
  profileUrl: string;
  vietnameseName?: string;
  websiteUrl?: string;
  scholarUrl?: string;
  linkedinUrl?: string;
  portraitSource?: string;
  university?: string;
  institutionType?: string;
  city?: string;
  state?: string;
  country?: string;
  department?: string;
  field?: string;
  track?: string;
  rank?: string;
  researchAreas?: string[];
  undergradYear?: number;
  undergradInstitution?: string;
  msInstitution?: string;
  phdYear?: number;
  phdInstitution?: string;
  mdInstitution?: string;
  postdocInstitution?: string;
}

type OptionalFieldKey = Exclude<keyof SubmissionDraft, 'name' | 'profileUrl' | 'track'>;

interface FieldSpec {
  key: OptionalFieldKey;
  label: string;
  bodyLabel: string;
  kind?: 'text' | 'url' | 'number' | 'select';
  placeholder?: string;
  options?: readonly string[];
  emptyOption?: string;
  help?: string;
  row?: boolean;
  portraitPreview?: boolean;
}

const CURRENT_YEAR = new Date().getFullYear();

const OPTIONAL_FIELDS: readonly FieldSpec[] = [
  {
    key: 'vietnameseName',
    label: 'Vietnamese name',
    bodyLabel: 'Vietnamese name',
    placeholder: 'e.g. Trần Lê-Nam (type with diacritics, e.g. Họ Tên)',
  },
  {
    key: 'websiteUrl',
    label: 'Website (personal page, or lab site)',
    bodyLabel: 'Website',
    kind: 'url',
    placeholder: 'https:// (personal homepage or lab site)',
  },
  {
    key: 'scholarUrl',
    label: 'Google Scholar profile',
    bodyLabel: 'Google Scholar',
    kind: 'url',
    placeholder: 'https://scholar.google.com/…',
  },
  {
    key: 'linkedinUrl',
    label: 'LinkedIn profile',
    bodyLabel: 'LinkedIn',
    kind: 'url',
    placeholder: 'https://www.linkedin.com/in/…',
  },
  {
    key: 'portraitSource',
    label: 'Profile picture URL',
    bodyLabel: 'Profile picture URL',
    kind: 'url',
    placeholder: 'https://… (official institutional or personal profile image)',
    help: 'You may provide a direct image URL. Maintainers will review it and create the roster portrait.',
    portraitPreview: true,
  },
  {
    key: 'university',
    label: 'Employer or institution',
    bodyLabel: 'Employer or institution',
    placeholder: 'e.g. University of Washington, Allen Institute, Google, etc.',
  },
  {
    key: 'institutionType',
    label: 'Institution type',
    bodyLabel: 'Institution type',
    kind: 'select',
    options: INSTITUTION_TYPES,
  },
  {
    key: 'department',
    label: 'Department',
    bodyLabel: 'Department',
    placeholder: 'e.g. Computer Science',
  },
  { key: 'field', label: 'Broad field', bodyLabel: 'Broad field', kind: 'select', options: FIELDS },
  {
    key: 'city',
    label: 'City',
    bodyLabel: 'City',
    placeholder: 'e.g. Seattle, Singapore, Paris',
    row: true,
  },
  {
    key: 'state',
    label: 'State / Province',
    bodyLabel: 'State/Province',
    placeholder: 'e.g. Washington, Ontario, NSW',
    row: true,
  },
  {
    key: 'country',
    label: 'Country',
    bodyLabel: 'Country',
    placeholder: 'e.g. United States, Singapore, Australia, France, Canada',
  },
  {
    key: 'rank',
    label: 'Career level',
    bodyLabel: 'Rank',
    kind: 'select',
    options: RANKS,
    emptyOption: 'Not sure',
  },
  {
    key: 'undergradYear',
    label: 'Undergraduate completion year',
    bodyLabel: 'Undergraduate year',
    kind: 'number',
    placeholder: 'e.g. 2010',
    row: true,
  },
  {
    key: 'undergradInstitution',
    label: 'Undergraduate institution',
    bodyLabel: 'Undergraduate institution',
    placeholder: 'e.g. University of Washington',
    row: true,
  },
  {
    key: 'msInstitution',
    label: "Master's institution",
    bodyLabel: "Master's institution",
    placeholder: 'e.g. Stanford University',
  },
  {
    key: 'phdYear',
    label: 'PhD year',
    bodyLabel: 'PhD year',
    kind: 'number',
    placeholder: 'e.g. 2018',
    row: true,
  },
  {
    key: 'phdInstitution',
    label: 'PhD institution',
    bodyLabel: 'PhD institution',
    placeholder: 'e.g. MIT',
    row: true,
  },
  {
    key: 'mdInstitution',
    label: 'MD institution',
    bodyLabel: 'MD institution',
    placeholder: 'e.g. Johns Hopkins University',
  },
  {
    key: 'postdocInstitution',
    label: 'Completed postdoc institution',
    bodyLabel: 'Postdoc institution',
    placeholder: 'e.g. Carnegie Mellon University',
  },
  {
    key: 'researchAreas',
    label: 'Research areas (comma-separated)',
    bodyLabel: 'Research areas',
    placeholder: 'e.g. Machine Learning, Robotics',
  },
];

function renderFieldControl(spec: FieldSpec): string {
  const id = escapeHtml(spec.key);
  const preview = spec.portraitPreview
    ? '<div id="portrait-preview" class="portrait-preview" hidden><img id="portrait-preview-image" alt="Existing profile picture" width="96" height="120" /><span>Existing picture</span></div>'
    : '';
  const control =
    spec.kind === 'select'
      ? `<select id="${id}" name="${id}"><option value="">${escapeHtml(spec.emptyOption ?? 'Unspecified / Maintainer will check')}</option>${(spec.options ?? []).map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('')}</select>`
      : `<input id="${id}" name="${id}" type="${spec.kind ?? 'text'}"${spec.kind === 'number' ? ` min="1900" max="${CURRENT_YEAR}"` : ''} placeholder="${escapeHtml(spec.placeholder ?? '')}" />`;
  const help = spec.help ? `<p class="form-help">${escapeHtml(spec.help)}</p>` : '';
  return `<label for="${id}">${escapeHtml(spec.label)}</label>${preview}${control}${help}`;
}

function renderOptionalFields(): string {
  const blocks: string[] = [];
  for (let i = 0; i < OPTIONAL_FIELDS.length; i++) {
    const spec = OPTIONAL_FIELDS[i];
    if (spec.key === 'rank') {
      blocks.push(`<fieldset class="form-section">
        <legend>Employment track</legend>
        <label class="radio-row"><input type="radio" name="track" value="" checked />Unspecified / Maintainer will check</label>
        ${TRACKS.map((t) => `<label class="radio-row"><input type="radio" name="track" value="${escapeHtml(t)}" />${escapeHtml(t)}</label>`).join('')}
      </fieldset>`);
    }
    const next = OPTIONAL_FIELDS[i + 1];
    if (spec.row && next?.row) {
      blocks.push(
        `<div class="form-section form-row"><div>${renderFieldControl(spec)}</div><div>${renderFieldControl(next)}</div></div>`,
      );
      i++;
    } else {
      blocks.push(`<div class="form-section">${renderFieldControl(spec)}</div>`);
    }
  }
  return blocks.join('');
}

function renderShell() {
  app.innerHTML = `

    <main>
      <article class="man-page">
        <p class="man-running-head"><span>SUBMIT(1)</span><span class="man-running-title"><a class="man-running-brand" href="${import.meta.env.BASE_URL}index.html" aria-label="VietProfs directory"><img class="brand-logo" src="${import.meta.env.BASE_URL}vietprofs-bamboo-v.svg" alt="" width="20" height="20"><span class="man-running-label">Submission Manual</span></a></span><span>SUBMIT(1)</span></p>

        <section class="man-section name-section">
          <h2>NAME</h2>
          <div class="identity">
            <div class="identity-details">
              <div class="name-heading">
                <h1>Submit or Update an Entry</h1>
              </div>
              <p class="synopsis">Submit a new person, suggest corrections to an existing profile, or share a source-backed academic connection between roster members.</p>
            </div>
          </div>
        </section>

        <section class="man-section">
          <h2>ACTION</h2>
          <fieldset class="form-section purpose-toggle" id="purpose-toggle">
            <legend>What are you doing?</legend>
            <label class="radio-row">
              <input type="radio" name="purpose" value="add" checked />
              Add new people
            </label>
            <label class="radio-row">
              <input type="radio" name="purpose" value="update" />
              Modify an existing entry
            </label>
            <label class="radio-row">
              <input type="radio" name="purpose" value="connection" />
              Submit an academic connection
            </label>
          </fieldset>
        </section>

        <form id="submit-form" class="submit-form" novalidate>
          <section class="man-section form-group" id="add-mode-section">
            <h2 id="add-mode-heading">SUBMIT INFORMATION</h2>
            <p class="criteria" id="bulk-criteria">
              Paste anything: a name, a link to someone's institutional profile or homepage, or a link to a
              page that lists several people (a department directory, a lab site). Plain text is fine —
              one item per line, or however you have it. Feel free to include any other notes or evidence
              here too — whatever helps us verify and add them.
            </p>
            <div class="form-section">
              <label for="bulkInput" id="bulkInput-label">Names, links, or notes</label>
              <textarea id="bulkInput" name="bulkInput" rows="7" placeholder="e.g.&#10;Jane T. Nguyen — https://cs.example.edu/~jnguyen&#10;https://example.edu/faculty-directory&#10;Some Name, Some University"></textarea>
            </div>
            <p class="form-help" id="add-mode-details-help">
              Have full details for one person instead of a link? <button type="button" class="link-button" id="add-mode-details-toggle">Enter them directly</button>.
            </p>
          </section>

          <section class="man-section form-group" id="connection-section" hidden>
            <h2>ACADEMIC CONNECTION</h2>
            <p class="form-group-description">Suggest a source-backed academic relationship between two people already listed in VietProfs. Choose both people from the roster so maintainers can resolve their permanent IDs.</p>
            <div class="form-section">
              <label for="connectionPersonA">First person <span class="form-help-inline">For advisor or mentor relationships, enter the advisor or mentor first.</span></label>
              <select id="connectionPersonA" name="connectionPersonA">
                <option value="">Choose a roster member</option>
              </select>
            </div>
            <div class="form-section">
              <label for="connectionPersonB">Second person</label>
              <select id="connectionPersonB" name="connectionPersonB">
                <option value="">Choose a roster member</option>
              </select>
            </div>
            <div class="form-section">
              <label for="connectionType">Relationship</label>
              <select id="connectionType" name="connectionType">
                <option value="">Choose a relationship</option>
                <option value="doctoral-advisor">Doctoral advisor / advisee</option>
                <option value="masters-advisor">Master’s thesis advisor / advisee</option>
                <option value="undergraduate-advisor">Undergraduate thesis advisor / advisee</option>
                <option value="postdoctoral-mentor">Postdoctoral mentor / researcher</option>
                <option value="coauthor">Coauthors</option>
                <option value="grant-collaborator">Shared funded award (PI, co-PI, multiple PD/PI, or equivalent)</option>
                <option value="patent-coinventor">Patent co-inventors</option>
              </select>
              <p class="form-help" id="connection-type-help">Choose the connection type supported by the source. Advisor and mentor relationships are directional; the first person should be the advisor or mentor.</p>
            </div>
            <div class="form-section">
              <label for="connectionEvidence">Evidence for this relationship</label>
              <textarea id="connectionEvidence" name="connectionEvidence" rows="3" placeholder="Explain what the source shows. For example: the dissertation record names A as B’s doctoral advisor."></textarea>
            </div>
            <div class="form-section">
              <label for="connectionSources">Source links for this relationship (one URL per line)</label>
              <textarea id="connectionSources" name="connectionSources" rows="3" placeholder="https://…"></textarea>
              <p class="form-help">Add sources that support the selected relationship. Prefer institutional records, publisher pages, official funder records (such as NSF Award Search, NIH RePORTER, or another relevant public award database), or patent-office records. For a shared award, include the funder and award number, and link to the official record showing both people in joint award-leadership roles. A shared institution or lab alone does not establish a connection.</p>
            </div>
            <div class="form-section">
              <label for="connectionWorks">Publications, awards, or patents supporting this relationship (one per line)</label>
              <textarea id="connectionWorks" name="connectionWorks" rows="3" placeholder="Title · year · DOI, award number, or patent number · URL"></textarea>
              <p class="form-help">For coauthors, include at least two shared publications. For a shared award or patent, include one record with its title, year, funder and award number, or patent number, plus the source URL. Leave blank for advisor and mentor relationships.</p>
            </div>
          </section>

          <section class="man-section form-group required-group" aria-labelledby="required-heading" id="required-section">
            <h2 id="required-heading">Required</h2>
            <p class="form-group-description" id="required-description">These two fields are needed to verify the submission.</p>

            <div class="form-section">
              <label for="name">Full name</label>
              <input id="name" name="name" type="text" placeholder="e.g. ThanhVu H. Nguyen" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="name-suggestions" aria-describedby="name-hint" />
              <div id="name-suggestions" class="correction-suggestions" role="listbox" hidden></div>
              <p class="form-help" id="name-hint">If this person is already listed, typing their name will suggest them and pre-fill their details for editing.</p>
              <p class="form-help notice" id="name-match-notice" hidden></p>
            </div>

            <div class="form-section">
              <label for="profileUrl">Profile or verification link <span class="info-icon" tabindex="0" role="img" aria-label="Why this is required" data-tooltip="We need at least one link (institutional profile, personal site, LinkedIn, etc.) to verify and add this entry.">i</span></label>
              <input id="profileUrl" name="profileUrl" type="url" placeholder="https://… (any link that helps verify this person)" />
            </div>

            <div class="form-section">
              <label class="radio-row">
                <input id="selfSubmission" name="selfSubmission" type="checkbox" />
                I am this person
              </label>
              <p class="form-help">Check this if the entry is about you, so the maintainers know the details come from you.</p>
            </div>
          </section>

          <details class="man-section form-group optional-group" id="optional-details">
            <summary id="optional-heading">Optional details</summary>
            <p class="form-group-description">Share any details you have; maintainers will verify and complete the record.</p>
            ${renderOptionalFields()}
          </details>

          <section class="man-section">
            <h2>DELIVERY</h2>
            <div class="submit-actions">
              <button type="submit" class="submit-btn" name="delivery" value="email">Send by email</button>
              <button type="submit" class="submit-btn" name="delivery" value="github">Submit as a GitHub issue</button>
            </div>
            <p class="submit-hint" id="submit-hint">
              Email is the easiest option and does not require a GitHub account. It opens a pre-filled
              message to the maintainers. GitHub is optional and opens a pre-filled issue for anyone who
              prefers to submit there.
            </p>
          </section>
        </form>

        ${renderSeeAlso(import.meta.env.BASE_URL, 'submit')}
      </article>
    </main>
  `;
}

const MAX_MAILTO_URL_LENGTH = 1900;
const MAX_GITHUB_URL_LENGTH = 7500;

function buildEmailUrl(title: string, body: string): string {
  // mailto: expects %20 rather than '+' for spaces in some mail clients.
  const params = new URLSearchParams({ subject: title, body }).toString().replace(/\+/g, '%20');
  return `mailto:${SUBMISSION_EMAIL}?${params}`;
}

function buildGithubIssueUrl(title: string, body: string): string {
  const params = new URLSearchParams({ title, body });
  return `https://github.com/${GITHUB_REPO}/issues/new?${params.toString()}`;
}

function openSubmission(viaGithub: boolean, title: string, body: string): void {
  const build = viaGithub ? buildGithubIssueUrl : buildEmailUrl;
  const maxLength = viaGithub ? MAX_GITHUB_URL_LENGTH : MAX_MAILTO_URL_LENGTH;
  let url = build(title, body);
  if (url.length > maxLength) {
    const notice =
      '\n\n[Submission text was too long for a URL and has been copied to your clipboard — please paste the full text here.]';
    let truncated = body;
    while (truncated.length > 0 && build(title, truncated + notice).length > maxLength) {
      truncated = truncated.slice(0, Math.floor(truncated.length * 0.75));
    }
    url = build(title, truncated + notice);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(body)
        .then(() =>
          showToast(
            'Submission is long for a link — full text copied to your clipboard so you can paste it.',
            5000,
          ),
        )
        .catch(() =>
          showToast(
            'Submission is too long for a link; please copy your notes and paste them into the message.',
            5000,
          ),
        );
    } else {
      showToast(
        'Submission is too long for a link; please copy your notes and paste them into the message.',
        5000,
      );
    }
  }
  if (viaGithub) {
    window.open(url, '_blank', 'noopener,noreferrer');
  } else {
    window.location.href = url;
  }
}

const FIELD_LABELS: Partial<Record<keyof SubmissionDraft, string>> = {
  profileUrl: 'Profile or verification link',
  track: 'Employment track',
  ...Object.fromEntries(OPTIONAL_FIELDS.map((spec) => [spec.key, spec.bodyLabel])),
};

const FIELD_ORDER: (keyof SubmissionDraft)[] = [
  'profileUrl',
  ...OPTIONAL_FIELDS.flatMap((spec) =>
    spec.key === 'rank' ? (['track', 'rank'] as const) : [spec.key],
  ),
];

function entryValueFor(entry: RosterEntry, key: keyof SubmissionDraft): string {
  if (key === 'field') return fieldOf(entry.department, entry.university, entry.researchAreas);
  if (key === 'institutionType') return institutionTypeOf(entry);
  return formatValue((entry as unknown as Record<string, unknown>)[key]);
}

function formatValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

// Facts the person states about themself are kept unless a source contradicts them, so the body
// says when the submitter is the person the entry is about.
function submitterLines(self: boolean): string[] {
  return self ? ['Submitted by: the person this entry is about'] : [];
}

function buildNewEntryBody(entry: SubmissionDraft, notes: string, self: boolean): string {
  const lines = [
    'Request: New entry',
    'Direct update: yes',
    ...submitterLines(self),
    '',
    `Name: ${entry.name}`,
  ];
  for (const key of FIELD_ORDER) {
    const value = formatValue(entry[key]);
    if (value) lines.push(`${FIELD_LABELS[key]}: ${value}`);
  }
  if (notes) lines.push('', `Notes / evidence links: ${notes}`);
  return lines.join('\n');
}

// The bulk path intentionally does not parse or structure the pasted text. Keeping it raw lets
// the maintainer distinguish fields the submitter actually asserted (direct) from details found
// later while researching the submission.
function buildBulkSubmissionBody(bulkText: string, entry: SubmissionDraft, self: boolean): string {
  const lines = [
    'Request: New entry submission',
    'Direct update: yes',
    ...submitterLines(self),
    '',
    'Submitted information:',
    bulkText,
  ];
  const structuredLines: string[] = [];
  if (entry.name) structuredLines.push(`Name: ${entry.name}`);
  for (const key of FIELD_ORDER) {
    const value = formatValue(entry[key]);
    if (value) structuredLines.push(`${FIELD_LABELS[key]}: ${value}`);
  }
  if (structuredLines.length)
    lines.push('', 'Additional structured details for one person:', ...structuredLines);
  return lines.join('\n');
}

function buildUpdateBody(
  matchedEntry: RosterEntry,
  entry: SubmissionDraft,
  notes: string,
  self: boolean,
): string {
  const nameChanged = Boolean(entry.name) && entry.name !== matchedEntry.name;
  const lines = [
    'Request: Update existing entry',
    'Direct update: yes',
    ...submitterLines(self),
    '',
    `VietProfs ID: ${matchedEntry.id}`,
    `VietProfs profile: https://vietprofs.roars.dev/${personPath(matchedEntry.id)}`,
    ...(nameChanged
      ? [`Current name: ${matchedEntry.name}`, `Proposed name: ${entry.name}`]
      : [`Name: ${matchedEntry.name}`]),
    '',
    'Changes:',
  ];
  const changes: string[] = [];
  if (entry.name && entry.name !== matchedEntry.name) {
    changes.push(`- Name: ${matchedEntry.name} → ${entry.name}`);
  }
  for (const key of FIELD_ORDER) {
    const oldValue = entryValueFor(matchedEntry, key);
    const newValue = formatValue(entry[key]);
    if (oldValue !== newValue) {
      changes.push(`- ${FIELD_LABELS[key]}: ${oldValue || '(none)'} → ${newValue || '(removed)'}`);
    }
  }
  lines.push(...(changes.length ? changes : ['- No field changes submitted.']));
  if (notes) lines.push('', `Notes / evidence links: ${notes}`);
  return lines.join('\n');
}

function buildConnectionBody(
  form: SubmitForm,
  entriesById: Map<string, RosterEntry> | null,
): string {
  const relType = form.connectionType.value as RelationshipType;
  const directional = isDirectionalRelationship(relType);
  const personA = entriesById?.get(form.connectionPersonA.value);
  const personB = entriesById?.get(form.connectionPersonB.value);
  const lines = [
    'Request: Review proposed academic connection',
    'Verify both identities and the evidence before adding this relationship.',
    '',
    `First person${directional ? ' (advisor/mentor)' : ''}: ${personA?.name ?? form.connectionPersonA.value} (${personA?.id ?? 'unresolved ID'})`,
    `Second person${directional ? ' (advisee/researcher)' : ''}: ${personB?.name ?? form.connectionPersonB.value} (${personB?.id ?? 'unresolved ID'})`,
    `Relationship: ${RELATIONSHIP_LABELS[relType] ?? form.connectionType.value}`,
    '',
    'Evidence explanation:',
    form.connectionEvidence.value.trim(),
    '',
    'Evidence sources:',
    form.connectionSources.value.trim(),
  ];
  const works = form.connectionWorks.value.trim();
  if (works) lines.push('', 'Shared publications, awards, or patents:', works);
  return lines.join('\n');
}

function validateConnectionEvidence(form: SubmitForm): boolean {
  const worksInput = form.connectionWorks as HTMLTextAreaElement;
  const works = worksInput.value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const minimumWorks = SYMMETRIC_TYPE_MIN_WORKS[form.connectionType.value as RelationshipType] ?? 0;
  worksInput.setCustomValidity(
    minimumWorks > 0 && works.length < minimumWorks
      ? `Add at least ${minimumWorks} qualifying ${minimumWorks === 1 ? 'work or record' : 'shared works'}, one per line.`
      : '',
  );
  return form.reportValidity();
}

function populateEntry(form: SubmitForm, entry: RosterEntry): void {
  form.dataset.editingId = entry.id;
  const optionalDetails = form.querySelector('.optional-group') as HTMLDetailsElement | null;
  if (optionalDetails) optionalDetails.open = true;
  form.name.value = entry.name;
  for (const key of ENTRY_FIELD_NAMES) {
    const control = form[key];
    if (control) control.value = entryValueFor(entry, key);
  }
  updatePortraitPreview(form, entry);
  const trackValue = entry.track ?? '';
  (form as unknown as HTMLFormElement)
    .querySelectorAll<HTMLInputElement>('input[name="track"]')
    .forEach((radio) => {
      radio.checked = radio.value === trackValue;
    });
}

// Profile pages link here with ?missing=phdYear,scholarUrl,… for the fields the entry lacks. Only
// fields that are still empty are highlighted, and the first one is focused.
function highlightMissing(form: SubmitForm, entry: RosterEntry, requested: string): void {
  const fields = requested
    .split(',')
    .filter(isRequestableField)
    .filter((field) => !entry[field]);
  if (!fields.length) return;
  for (const field of fields) form[field]?.classList.add('field-missing');
  const notice = byId('name-match-notice');
  notice.append(
    document.createElement('br'),
    `Not on record yet: ${fields.map((field) => REQUESTABLE_FIELDS[field]).join(', ')}. Fill in whatever you know.`,
  );
  form[fields[0]]?.focus();
}

function updatePortraitPreview(form: SubmitForm, entry: RosterEntry | null): void {
  const preview = form.querySelector('#portrait-preview') as HTMLDivElement | null;
  const image = form.querySelector('#portrait-preview-image') as HTMLImageElement | null;
  if (!preview || !image) return;
  if (entry?.portrait) {
    image.src = `${import.meta.env.BASE_URL}${entry.portrait}`;
    preview.hidden = false;
  } else {
    image.removeAttribute('src');
    preview.hidden = true;
  }
}

function findMatchedEntry(
  form: SubmitForm,
  entriesById: Map<string, RosterEntry> | null,
  entriesByName: Map<string, RosterEntry> | null,
  displayNameCounts: Map<string, number> | null,
  name: string,
  purpose: string,
): RosterEntry | undefined {
  const byIdMatch = entriesById?.get(form.dataset.editingId ?? '');
  if (byIdMatch) return byIdMatch;
  // In Add mode, only treat a submission as an update when the user explicitly chose an existing
  // suggestion (setting editingId); a new person can share a common name with an existing scholar.
  if (purpose === 'add') return undefined;
  const key = name.toLocaleLowerCase().trim();
  if (displayNameCounts && (displayNameCounts.get(key) ?? 0) !== 1) return undefined;
  return entriesByName?.get(key);
}

const ENTRY_FIELD_NAMES: (keyof SubmissionDraft)[] = [
  'profileUrl',
  ...OPTIONAL_FIELDS.map((spec) => spec.key),
];

function clearAutoPopulatedEntry(form: SubmitForm, { clearName = false } = {}): void {
  if (clearName) form.name.value = '';
  for (const fieldName of ENTRY_FIELD_NAMES) {
    const control = form[fieldName];
    if (control) {
      control.value = '';
      control.classList.remove('field-missing');
      control.setCustomValidity('');
    }
  }
  (form as unknown as HTMLFormElement)
    .querySelectorAll<HTMLInputElement>('input[name="track"]')
    .forEach((radio) => {
      radio.checked = radio.defaultChecked;
    });
  const selfCheckbox = form.selfSubmission as HTMLInputElement | undefined;
  if (selfCheckbox) selfCheckbox.checked = false;
  updatePortraitPreview(form, null);
  const optionalDetails = form.querySelector('.optional-group') as HTMLDetailsElement | null;
  if (optionalDetails) optionalDetails.open = false;
  const notice = document.getElementById('name-match-notice');
  if (notice) notice.hidden = true;
  const suggestions = document.getElementById('name-suggestions');
  if (suggestions) suggestions.hidden = true;
}

function getPurpose(): string {
  return (
    (document.querySelector('input[name="purpose"]:checked') as HTMLInputElement | null)?.value ??
    'add'
  );
}

function onSubmit(
  e: SubmitEvent,
  entriesById: Map<string, RosterEntry> | null,
  entriesByName: Map<string, RosterEntry> | null,
  displayNameCounts: Map<string, number> | null,
): void {
  e.preventDefault();
  const form = e.target as unknown as SubmitForm;
  const purpose = getPurpose();
  const bulkText = form.bulkInput?.value.trim() ?? '';
  const requiredHidden = byId('required-section').hidden;
  const name = requiredHidden ? '' : form.name.value.trim();
  const viaGithub = (e.submitter as HTMLButtonElement | null)?.value === 'github';

  if (purpose === 'connection') {
    form.connectionPersonB.setCustomValidity('');
    if (!validateConnectionEvidence(form)) return;
    const personA = entriesById?.get(form.connectionPersonA.value);
    const personB = entriesById?.get(form.connectionPersonB.value);
    if (personA && personA.id === personB?.id) {
      form.connectionPersonB.setCustomValidity('Choose two different roster members.');
      form.connectionPersonB.reportValidity();
      return;
    }
    form.connectionPersonB.setCustomValidity('');
    const title = `VietProfs connection: ${personA?.name ?? form.connectionPersonA.value} + ${personB?.name ?? form.connectionPersonB.value}`;
    const body = buildConnectionBody(form, entriesById);
    openSubmission(viaGithub, title, body);
    return;
  }

  if (purpose === 'add' && !bulkText && !name) {
    form.bulkInput.setCustomValidity(
      'Paste at least a name or link, or enter one person’s details below.',
    );
    form.bulkInput.reportValidity();
    return;
  }
  form.bulkInput?.setCustomValidity('');

  if (purpose === 'add' && !bulkText && !requiredHidden && !form.profileUrl.value.trim()) {
    form.profileUrl.setCustomValidity(
      'Add an official profile or verification link for this person.',
    );
    form.profileUrl.reportValidity();
    return;
  }
  form.profileUrl?.setCustomValidity('');

  // Native reportValidity() cannot focus or display a message for an invalid control inside a
  // collapsed <details>, so open Optional details first if it holds any invalid field.
  const optionalDetails = byId<HTMLDetailsElement>('optional-details');
  const firstInvalid = form.querySelector(':invalid');
  if (firstInvalid && optionalDetails.contains(firstInvalid)) {
    optionalDetails.open = true;
  }
  if (!form.reportValidity()) return;

  const matchedEntry = requiredHidden
    ? undefined
    : findMatchedEntry(form, entriesById, entriesByName, displayNameCounts, name, purpose);

  const entry: SubmissionDraft = {
    name,
    profileUrl: requiredHidden ? '' : form.profileUrl.value.trim(),
    track: form.track.value || undefined,
  };
  const draftRecord = entry as unknown as Record<string, unknown>;
  for (const spec of OPTIONAL_FIELDS) {
    const raw = form[spec.key]?.value.trim() ?? '';
    if (!raw) continue;
    if (spec.key === 'researchAreas') {
      const areas = raw
        .split(',')
        .map((s: string) => s.trim())
        .filter(Boolean);
      if (areas.length) draftRecord[spec.key] = areas;
    } else if (spec.kind === 'number') {
      draftRecord[spec.key] = Number(raw);
    } else {
      draftRecord[spec.key] = raw;
    }
  }

  const self = (form.selfSubmission as HTMLInputElement | undefined)?.checked ?? false;
  let title;
  let body;
  if (purpose === 'add' && bulkText) {
    title = name ? `VietProfs submission: ${name} + more` : 'VietProfs submission: new candidates';
    body = buildBulkSubmissionBody(bulkText, entry, self);
  } else if (matchedEntry) {
    title = `VietProfs update: ${name}`;
    body = buildUpdateBody(matchedEntry, entry, bulkText, self);
  } else if (purpose === 'update') {
    title = `VietProfs update: ${name}`;
    body = buildNewEntryBody(entry, bulkText, self).replace(
      'Request: New entry',
      'Request: Update existing entry (unmatched name)',
    );
  } else {
    title = `VietProfs submission: ${name}`;
    body = buildNewEntryBody(entry, bulkText, self);
  }

  openSubmission(viaGithub, title, body);
}

// Every id below is rendered unconditionally by this module's own shell, so a miss is a
// programming error. Throwing names the offending id instead of failing later on `null.hidden`.
function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`submit.html is missing #${id}`);
  return element as T;
}

function setSectionDisabled(section: HTMLElement, disabled: boolean): void {
  section
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      'input, textarea, select',
    )
    .forEach((input) => {
      input.disabled = disabled;
    });
}

function applyPurpose(purpose: string): void {
  const form = document.getElementById('submit-form') as SubmitForm | null;
  const addModeSection = byId('add-mode-section');
  const optionalDetails = byId<HTMLDetailsElement>('optional-details');
  const connectionSection = byId('connection-section');
  const requiredSection = byId('required-section');
  const requiredHeading = byId('required-heading');
  const requiredDescription = byId('required-description');
  const bulkCriteria = byId('bulk-criteria');
  const bulkLabel = byId('bulkInput-label');
  const bulkInput = byId<HTMLTextAreaElement>('bulkInput');
  for (const id of ['bulkInput', 'profileUrl', 'connectionPersonB', 'connectionWorks']) {
    byId<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id).setCustomValidity('');
  }
  const bulkHelp = byId('add-mode-details-help');
  const nameInput = byId<HTMLInputElement>('name');
  const profileUrlInput = byId<HTMLInputElement>('profileUrl');
  const isAdd = purpose === 'add';
  const isConnection = purpose === 'connection';
  const isUpdate = !isAdd && !isConnection;
  if (isAdd && form?.dataset.editingId) {
    // Switching away from editing an existing entry into Add mode must not leak its prefilled
    // fields or editingId into a new-candidate submission.
    clearAutoPopulatedEntry(form, { clearName: true });
    delete form.dataset.editingId;
    requiredSection.classList.remove('expanded');
  }
  const suggestions = document.getElementById('name-suggestions');
  if (suggestions) suggestions.hidden = true;
  addModeSection.hidden = isConnection;
  // Updating an entry: identify it first (Required), then say what changed (Notes), then the
  // optional details. Adding: the paste box leads the form.
  if (isUpdate) requiredSection.after(addModeSection);
  else connectionSection.before(addModeSection);
  optionalDetails.hidden = isConnection;
  connectionSection.hidden = !isConnection;
  requiredSection.classList.toggle('single-entry-details', isAdd);
  requiredSection.hidden =
    isConnection || (isAdd && !requiredSection.classList.contains('expanded'));
  setSectionDisabled(addModeSection, isConnection);
  setSectionDisabled(optionalDetails, isConnection);
  setSectionDisabled(connectionSection, !isConnection);
  setSectionDisabled(requiredSection, requiredSection.hidden);
  requiredHeading.textContent = isAdd ? 'This person' : 'Required';
  requiredDescription.textContent = isAdd
    ? "You've filled in one person's full details directly, instead of pasting text above."
    : 'These two fields are needed to identify which entry to update.';
  bulkHelp.hidden = !isAdd;
  bulkCriteria.textContent = isAdd
    ? "Paste anything: a name, a link to someone's institutional profile or homepage, or a link to a page that lists several people (a department directory, a lab site). Plain text is fine — one item per line, or however you have it. Feel free to include any other notes or evidence here too — whatever helps us verify and add them."
    : 'Add any notes, corrections, or evidence links that will help us verify this update.';
  bulkLabel.textContent = isAdd ? 'Names, links, or notes' : 'Notes';
  byId('add-mode-heading').textContent = isUpdate ? 'WHAT CHANGED' : 'SUBMIT INFORMATION';
  bulkInput.placeholder = isAdd
    ? 'e.g.\nJane T. Nguyen — https://cs.example.edu/~jnguyen\nhttps://example.edu/faculty-directory\nSome Name, Some University'
    : 'e.g. Moved to a new university, updated title, corrected spelling, etc.';
  nameInput.required = isUpdate;
  profileUrlInput.required = isUpdate;
  for (const id of [
    'connectionPersonA',
    'connectionPersonB',
    'connectionType',
    'connectionEvidence',
    'connectionSources',
  ]) {
    byId<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id).required = isConnection;
  }
}

function initPurposeToggle() {
  const toggle = byId('purpose-toggle');
  const requiredSection = byId('required-section');
  const detailsButton = byId('add-mode-details-toggle');
  toggle.addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement;
    if (target.name === 'purpose') applyPurpose(target.value);
  });
  detailsButton.addEventListener('click', () => {
    requiredSection.classList.add('expanded');
    requiredSection.hidden = false;
    setSectionDisabled(requiredSection, false);
    byId<HTMLInputElement>('name').focus();
  });
  applyPurpose(getPurpose());
}

async function init() {
  renderShell();
  initPurposeToggle();
  const form = document.getElementById('submit-form') as SubmitForm;
  const nameInput = document.getElementById('name') as HTMLInputElement;
  const suggestions = document.getElementById('name-suggestions') as HTMLElement;
  const matchNotice = document.getElementById('name-match-notice') as HTMLElement;
  let entriesByName: Map<string, RosterEntry> | null = null;
  let entriesById: Map<string, RosterEntry> | null = null;
  let displayNameCounts: Map<string, number> | null = null;

  form.addEventListener('submit', (e: SubmitEvent) =>
    onSubmit(e, entriesById, entriesByName, displayNameCounts),
  );
  form.addEventListener('input', (event: Event) => {
    const input = event.target;
    if (
      input instanceof HTMLInputElement ||
      input instanceof HTMLTextAreaElement ||
      input instanceof HTMLSelectElement
    ) {
      input.setCustomValidity('');
    }
  });

  try {
    const roster = await loadRoster();
    entriesByName = new Map(roster.map((entry) => [entry.name.toLocaleLowerCase(), entry]));
    entriesById = new Map(roster.map((entry) => [entry.id, entry]));
    displayNameCounts = new Map<string, number>();
    for (const entry of roster) {
      const key = displayName(entry.name).toLocaleLowerCase();
      displayNameCounts.set(key, (displayNameCounts.get(key) ?? 0) + 1);
    }
    const sortedRoster = [...roster].sort(
      (a, b) => a.name.localeCompare(b.name) || a.university.localeCompare(b.university),
    );
    for (const fieldId of ['connectionPersonA', 'connectionPersonB']) {
      const select = byId<HTMLSelectElement>(fieldId);
      const fragment = document.createDocumentFragment();
      for (const entry of sortedRoster) {
        const option = document.createElement('option');
        option.value = entry.id;
        option.textContent = `${entry.name} · ${entry.university} · ${entry.id}`;
        fragment.append(option);
      }
      select.append(fragment);
    }
    byId<HTMLSelectElement>('connectionPersonB').addEventListener('change', (event) => {
      (event.currentTarget as HTMLSelectElement).setCustomValidity('');
    });
    const connectionType = byId<HTMLSelectElement>('connectionType');
    const connectionTypeHelp = byId<HTMLParagraphElement>('connection-type-help');
    const connectionTypeHelpText: Record<string, string> = {
      'doctoral-advisor':
        'Use an official dissertation or university record that names the doctoral advisor. Put the advisor first.',
      'masters-advisor':
        'Use a thesis or university record that names the master’s thesis advisor. Put the advisor first; course supervision alone is not enough.',
      'undergraduate-advisor':
        'Use a thesis or university record that names the undergraduate thesis advisor. Put the advisor first; course supervision alone is not enough.',
      'postdoctoral-mentor':
        'Use a source that explicitly identifies the postdoctoral mentor or advisor. Put the mentor first; a shared lab or institution alone is not enough.',
      coauthor:
        'Provide at least two qualifying shared scholarly works and sources that identify both authors.',
      'grant-collaborator':
        'Provide one funded award record from NSF, NIH, or another relevant funder that names both people in joint award-leadership roles, such as PI/co-PI or multiple PD/PI.',
      'patent-coinventor':
        'Provide one patent record that names both people as co-inventors on the same patent.',
    };
    connectionType.addEventListener('change', () => {
      byId<HTMLTextAreaElement>('connectionWorks').setCustomValidity('');
      connectionTypeHelp.textContent =
        connectionTypeHelpText[connectionType.value] ??
        'Choose the connection type supported by the source. Advisor and mentor relationships are directional; the first person should be the advisor or mentor.';
    });
    let matchingEntries: RosterEntry[] = [];

    function hideSuggestions() {
      suggestions.hidden = true;
      nameInput.setAttribute('aria-expanded', 'false');
    }

    function checkMatch(name: string) {
      const key = name.toLocaleLowerCase().trim();
      const entry =
        entriesById?.get(form.dataset.editingId ?? '') ??
        (getPurpose() !== 'add' && (displayNameCounts?.get(key) ?? 0) === 1
          ? entriesByName?.get(key)
          : undefined);
      if (entry) {
        const profileUrl = `${import.meta.env.BASE_URL}${personPath(entry.id)}`;
        matchNotice.innerHTML = `Editing existing entry <strong>${escapeHtml(entry.id)}</strong> · <a href="${escapeHtml(profileUrl)}">View permanent profile</a><br><strong>${escapeHtml(entry.name)}</strong> · ${escapeHtml(entry.university)} · ${escapeHtml(entry.department)}. Details pre-filled for editing.`;
        matchNotice.hidden = false;
      } else {
        matchNotice.hidden = true;
      }
    }

    const params = new URLSearchParams(window.location.search);
    const requestedEdit = params.get('edit');
    const entryToEdit =
      requestedEdit &&
      (entriesById?.get(requestedEdit) ??
        entriesByName?.get(requestedEdit.toLocaleLowerCase().trim()));
    const lockedEditId = entryToEdit ? entryToEdit.id : '';
    if (entryToEdit) {
      (
        document.querySelector('input[name="purpose"][value="update"]') as HTMLInputElement
      ).checked = true;
      applyPurpose('update');
      populateEntry(form, entryToEdit);
      checkMatch(entryToEdit.name);
      if (params.get('self') === '1') byId<HTMLInputElement>('selfSubmission').checked = true;
      highlightMissing(form, entryToEdit, params.get('missing') ?? '');
    }

    function showSuggestions(query: string) {
      if (!query) {
        hideSuggestions();
        return;
      }
      const normalizedQuery = stripDiacritics(query).toLowerCase();
      matchingEntries = roster
        .filter((entry) => {
          const asciiName = stripDiacritics(entry.name).toLowerCase();
          const native = entry.vietnameseName
            ? stripDiacritics(entry.vietnameseName).toLowerCase()
            : '';
          return asciiName.includes(normalizedQuery) || native.includes(normalizedQuery);
        })
        .slice(0, 8);
      if (matchingEntries.length === 0) {
        hideSuggestions();
        return;
      }
      suggestions.replaceChildren();
      matchingEntries.forEach((entry, index) => {
        const button = document.createElement('button');
        button.className = 'correction-suggestion';
        button.type = 'button';
        button.role = 'option';
        button.dataset.index = String(index);
        const name = document.createElement('strong');
        name.textContent = entry.name;
        const details = document.createElement('span');
        details.textContent = `${entry.university} · ${entry.department}`;
        button.append(name, details);
        suggestions.append(button);
      });
      suggestions.hidden = false;
      nameInput.setAttribute('aria-expanded', 'true');
    }

    nameInput.addEventListener('input', () => {
      const query = nameInput.value.trim().toLocaleLowerCase();
      // When editing a locked ?edit=<id> entry, let the user freely edit the name (including
      // stripping an internal " - University" suffix) without hijacking or wiping the form.
      if (lockedEditId && form.dataset.editingId === lockedEditId) {
        checkMatch(query);
        hideSuggestions();
        return;
      }
      const boundEntry = entriesById?.get(form.dataset.editingId ?? '');
      if (boundEntry && boundEntry.name.toLocaleLowerCase() !== query) {
        clearAutoPopulatedEntry(form);
        delete form.dataset.editingId;
      }
      const entry = entriesByName?.get(query);
      const isUniqueDisplayName = (displayNameCounts?.get(query) ?? 0) === 1;
      if (entry && getPurpose() === 'update' && isUniqueDisplayName) {
        if (entry.id !== form.dataset.editingId) {
          populateEntry(form, entry);
        }
        checkMatch(query);
        hideSuggestions();
        return;
      }
      checkMatch(query);
      showSuggestions(query);
    });

    suggestions.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
        '.correction-suggestion',
      );
      if (!button) return;
      const entry = matchingEntries[Number(button.dataset.index)];
      if (!entry) return;
      nameInput.value = entry.name;
      populateEntry(form, entry);
      checkMatch(entry.name);
      hideSuggestions();
    });

    // Keep the listbox open when keyboard focus moves from #name onto a suggestion option.
    const nameFieldSection = nameInput.closest('.form-section');
    nameFieldSection?.addEventListener('focusout', (event) => {
      const nextFocus = (event as FocusEvent).relatedTarget as Node | null;
      if (nextFocus && nameFieldSection.contains(nextFocus)) return;
      hideSuggestions();
    });
  } catch {
    // If roster fails to load, form still works normally without auto-complete
  }
}

init();
