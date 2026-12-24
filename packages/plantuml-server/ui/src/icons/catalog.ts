import { findMacros, type Macro } from '../editor/macros';

/**
 * The cloud icons of the bundled libraries. In each of them, one file per icon
 * defines a macro with the file's name: `awslib/compute/lambda` has
 * `Lambda(e_alias, e_label, e_techn)`.
 */

export interface Provider {
  /** Library name in an `!include`. */
  id: string;
  title: string;
  /** File that every icon needs, as written in an `!include`. */
  common: string;
  /** Start of every macro name, not repeated in the panel. */
  prefix: string;
}

export const PROVIDERS: readonly Provider[] = [
  { id: 'awslib', title: 'AWS', common: 'awslib/AWSCommon', prefix: '' },
  { id: 'azure', title: 'Azure', common: 'azure/AzureCommon', prefix: 'Azure' },
  { id: 'gcp', title: 'Google Cloud', common: 'gcp/GCPCommon', prefix: '' },
  {
    id: 'k8s',
    title: 'Kubernetes',
    common: 'k8s/Common',
    prefix: 'Kubernetes',
  },
];

export interface Icon {
  provider: Provider;
  /** `awslib/compute/Lambda`: what to include, and unique. */
  path: string;
  /** Readable name: `Simple Storage Service`. */
  title: string;
  macro: Macro;
  /** What it is called, in lower case: title, initials and nicknames. */
  names: string[];
  /** Lower-case text that a search looks in. */
  search: string;
}

// What people call them, where neither the name nor its initials say so.
const NICKNAMES: Record<string, string> = {
  simplestorageservice: 's3',
  elasticcontainerregistry: 'ecr docker',
  elastickubernetesservice: 'eks k8s',
  relationaldatabaseservice: 'rds sql',
  virtualprivatecloud: 'vpc',
  kubernetes_engine: 'gke k8s',
  azurekubernetesservice: 'aks k8s',
};

/** `SimpleStorageService`, `Cloud_SQL` -> words. */
function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/\bIo T/g, 'IoT ')
    .replace(/\b(Dynamo|Document) DB/g, '$1DB ')
    .split(/[\s_]+/)
    .filter(Boolean);
}

/** Icons of one library, given its files (path in the library -> lines). */
export function listIcons(
  provider: Provider,
  files: Readonly<Record<string, readonly string[]>>,
): Icon[] {
  const icons: Icon[] = [];
  for (const [file, lines] of Object.entries(files)) {
    const [folder, name] = file.split('/');
    if (!folder || !name || folder.startsWith('_')) {
      continue;
    }
    const own = lines.filter((line) => /^\s*!define\s/.test(line));
    const macro = [...findMacros(own, NO_INCLUDES).values()].find(
      (candidate) => candidate.name.toLowerCase() === name,
    );
    if (macro?.parameters?.[0]?.name !== 'alias') {
      continue;
    }
    const short = macro.name.startsWith(provider.prefix)
      ? macro.name.slice(provider.prefix.length)
      : macro.name;
    const words = wordsOf(short || macro.name);
    const names = [
      words.join(' '),
      words.map((word) => word[0]).join(''),
      ...(NICKNAMES[name]?.split(' ') ?? []),
    ].map((text) => text.toLowerCase());
    icons.push({
      provider,
      path: `${provider.id}/${folder}/${macro.name}`,
      title: words.join(' '),
      macro,
      names,
      search: [...names, macro.name, folder].join(' ').toLowerCase(),
    });
  }
  return icons.sort((a, b) => a.title.localeCompare(b.title, 'en'));
}

const NO_INCLUDES = { library: () => undefined, local: () => undefined };

/** Icons with every word of the query, best match first. */
export function searchIcons(icons: readonly Icon[], query: string): Icon[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const typed = terms.join(' ');
  if (!typed) {
    return [...icons];
  }
  const score = ({ search, names }: Icon) => {
    const words = search.split(' ');
    return (
      (names.includes(typed) ? 0 : 4) +
      (terms.every((term) => words.includes(term)) ? 0 : 2) +
      (search.startsWith(typed) ? 0 : 1)
    );
  };
  return icons
    .filter(({ search }) => terms.every((term) => search.includes(term)))
    .map((icon) => ({ icon, rank: score(icon) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ icon }) => icon);
}
