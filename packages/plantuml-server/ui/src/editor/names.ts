/**
 * Names a diagram defines (aliases, classes, participants, ...) and the places
 * where one is expected. PlantUML is many small languages, so this reads the
 * common forms line by line rather than parsing each diagram type.
 */

export interface DiagramName {
  /** As written to refer to it: `api`, `"Order DB"`, `[Worker]`. */
  name: string;
  /** Its displayed text, if different. */
  label?: string;
}

/** Something an arrow can start or end at. */
const END = String.raw`(?:"[^"]+"|\[[^\]]+\]|\([^)]+\)|:(?!\s)[^:]+:|[\p{L}\p{N}_$][\p{L}\p{N}_.$]*)`;
/** `"1"`, `"*"` beside an arrow. */
const COUNT = String.raw`(?:"[^"]*"\s*)?`;
const ARROW = String.raw`(?=[^\s"]{2})[<|*o+^#}x0\\/]*[-.=~]+(?:\[[^\]]*\])?(?:up|down|left|right|[udlr])?[-.=~]*[>|*o+{^#x0\\/]*`;

/** `[` alone: an arrow from outside, `[-> A`. */
const TO_ARROW = String.raw`^\s*(?:(${END})|\[)\s*${COUNT}${ARROW}\s*`;
const CONNECTION = new RegExp(`${TO_ARROW}(?:${COUNT}(${END}))?`, 'u');

const MEMBERS = 'class|interface|enum|annotation|object|map|json|struct|record';
const DECLARATION = new RegExp(
  String.raw`^\s*(?:create\s+)?(?:abstract\s+)?(?:${MEMBERS}|abstract|participant|actor|boundary|control|entity|database|collections|queue|component|state|usecase|node|cloud|folder|frame|package|namespace|rectangle|storage|artifact|card|file|stack|agent|person|hexagon|circle|diamond|container|action|process|protocol|exception|metaclass)\s+(${END})(?:\s+as\s+(${END}))?`,
  'u',
);
/** `[API Gateway] as api`, `(Buy) as buy`, `:User: as user` */
const SHAPE = new RegExp(
  String.raw`^\s*(\[[^\]]+\]|\([^)]+\)|:(?!\s)[^:]+:)(?:\s+as\s+(${END}))?\s*(?:$|[{#]|<<)`,
  'u',
);
/** `Container(web, "Web", ...)`, `$service(orders, "Orders")` */
const MACRO =
  /^\s*(\$?\w+)\(\s*([\p{L}_][\p{L}\p{N}_]*)\s*(?:[,)]\s*(?:"([^"]*)")?)/u;
/** Macros whose first arguments are names that exist already. */
const CONNECTING_MACRO = String.raw`(?:(?:Bi)?Rel|Lay_|Update(?:Element|Rel)Style)\w*`;
/** Opens a body of members, which look like macro calls: `add(item)`. */
const MEMBERS_START = new RegExp(
  String.raw`^\s*(?:abstract\s+)?(?:${MEMBERS}|abstract)\b.*\{\s*$`,
);

const isPlain = (text: string) => !/^["[(:]/.test(text);
const unwrapped = (text: string) =>
  isPlain(text) ? text : text.slice(1, -1).trim();

export function findNames(lines: Iterable<string>): DiagramName[] {
  const found = new Map<string, DiagramName>();
  const add = (name: string | undefined, label?: string) => {
    // $ is a preprocessor variable, [*] and [H] are state markers.
    if (!name || name.includes('$') || /^\[(?:\*|H\*?)\]$/.test(name)) {
      return;
    }
    const text = label && label !== name ? { label } : {};
    if (!found.has(name) || (text.label && !found.get(name)?.label)) {
      found.set(name, { name, ...text });
    }
  };
  const addAliased = (first?: string, second?: string) => {
    if (!first || !second) {
      add(first);
    } else if (isPlain(first) && !isPlain(second)) {
      add(first, unwrapped(second)); // api as "API Gateway"
    } else {
      add(second, unwrapped(first)); // "API Gateway" as api
    }
  };

  let inComment = false;
  let inMembers = false;
  for (const line of lines) {
    if (inComment || /^\s*\/'/.test(line)) {
      inComment = !line.includes("'/");
      continue;
    }
    if (inMembers) {
      inMembers = !/^\s*\}/.test(line);
      continue;
    }
    if (/^\s*['!@]/.test(line)) {
      continue;
    }
    inMembers = MEMBERS_START.test(line);
    const connection = CONNECTION.exec(line);
    if (connection) {
      add(connection[1]);
      add(connection[2]);
      continue;
    }
    const declaration = DECLARATION.exec(line) ?? SHAPE.exec(line);
    if (declaration) {
      addAliased(declaration[1], declaration[2]);
      continue;
    }
    const macro = MACRO.exec(line);
    if (macro && !new RegExp(`^${CONNECTING_MACRO}$`).test(macro[1] ?? '')) {
      add(macro[2], macro[3]);
    }
  }
  return [...found.values()];
}

const NAME_EXPECTED = new RegExp(
  [
    `${TO_ARROW}${COUNT}$`,
    String.raw`^\s*(?:activate|deactivate|destroy)\s+$`,
    String.raw`^\s*[hr]?note\s+(?:left|right|top|bottom)\s+of\s+$`,
    String.raw`^\s*[hr]?note\s+over\s+(?:${END}\s*,\s*)*$`,
    String.raw`^\s*(?:abstract\s+)?(?:class|interface|abstract)\s+\S+\s+(?:extends|implements)\s+$`,
    String.raw`^\s*${CONNECTING_MACRO}\(\s*(?:\w+\s*,\s*)?$`,
  ].join('|'),
  'u',
);

/** Whether the text of a line so far calls for the name of something. */
export const expectsName = (before: string): boolean =>
  NAME_EXPECTED.test(before);
