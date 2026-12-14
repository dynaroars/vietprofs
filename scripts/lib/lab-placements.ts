import { isLikelyVietnameseName } from '../name-screen.ts';
import { stripHtml } from './utils.ts';

const labStopWords = new Set([
  'University',
  'City',
  'Province',
  'Professor',
  'Assistant',
  'Associate',
  'Department',
  'Institute',
  'College',
  'School',
  'Center',
  'Centre',
  'Research',
  'National',
  'Science',
  'Sciences',
  'Engineering',
  'Technology',
  'Team',
  'Faculty',
  'Postdoctoral',
  'Researcher',
  'Student',
  'Students',
  'Trainee',
  'Trainees',
  'Graduate',
  'Graduates',
  'Undergraduate',
  'Senior',
  'Scientist',
  'Director',
  'Member',
  'Members',
  'Former',
  'Current',
  'Alumni',
  'Master',
  'Bioinformatics',
  'Software',
  'Engineer',
  'Lecturer',
  'Lab',
  'Group',
  'Home',
  'News',
  'People',
  'Contact',
]);

const titlePattern =
  /\b(?:Assistant Professor|Associate Professor|Staff Scientist|Senior Lecturer|Lecturer|Professor)\b/gi;
const namePattern =
  /(?<!\p{L})\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?(?:\s+\p{Lu}\.?)?(?:\s+\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?){1,3}(?!\p{L})/gu;

// These are research leads. Never carry a title over to a neighboring directory row.
// Keep the source spelling (including diacritics) for the later identity check.
export function* labPlacements(html: string) {
  const text = stripHtml(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?(?:li|tr|p|article|div|br|h[1-6])\b[^>]*>/gi, ' | ')
      .replace(/<\/?t[dh]\b[^>]*>/gi, ' , '),
  ).normalize('NFC');
  for (const row of text.split(/[|;]/)) {
    const titles = [...row.matchAll(titlePattern)];
    if (titles.length !== 1) continue;
    const [match] = titles;
    const snippet = row
      .slice(Math.max(0, match.index - 100), match.index + match[0].length + 100)
      .trim();
    const names = snippet.replace(titlePattern, '|').replace(/\bDr\.?\s+/g, ' ');
    for (const candidate of names.matchAll(namePattern)) {
      const name = candidate[0];
      if (name.split(/\s+/).some((w) => labStopWords.has(w.replace(/\./g, '')))) continue;
      if (isLikelyVietnameseName(name)) yield { name, title: match[0], snippet };
    }
  }
}
