import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';

import { plantumlCompletion } from './completion';

/** Completes at the | in the text. */
async function complete(text: string, explicit = false) {
  const pos = text.indexOf('|');
  const doc = text.slice(0, pos) + text.slice(pos + 1);
  const result = await plantumlCompletion(
    new CompletionContext(EditorState.create({ doc }), pos, explicit),
  );
  return result && { ...result, labels: result.options.map((o) => o.label) };
}

describe('names of the diagram', () => {
  const declared = 'component api\ndatabase "Main DB" as db\n';

  it('are offered alone where only a name fits', async () => {
    const result = await complete(`${declared}api --> |`);
    expect(result?.labels).toEqual(['api', 'db']);
    expect(result?.options[1]?.detail).toBe('Main DB');
    expect((await complete(`${declared}api --> d|`))?.labels).toEqual([
      'api',
      'db',
    ]);
  });

  it('come with keywords at the start of a line', async () => {
    const labels = (await complete(`${declared}a|`))?.labels;
    expect(labels).toEqual(expect.arrayContaining(['api', 'actor']));
  });

  it('do not include the word being typed', async () => {
    expect((await complete('api --> new|'))?.labels).toEqual(['api']);
  });

  it('step aside once a name is complete, so Enter ends the line', async () => {
    expect(await complete(`${declared}api --> db|`)).toBeNull();
    expect(await complete(`${declared}api|`)).toBeNull();
    expect(await complete(`${declared}api --> db|`, true)).not.toBeNull();
  });

  it('stay out of labels and new names', async () => {
    for (const line of ['api --> db : ap|', 'component ap|']) {
      expect((await complete(`${declared}${line}`))?.labels).not.toContain(
        'api',
      );
    }
  });

  it('do not pop up while an arrow is typed', async () => {
    expect(await complete(`${declared}api --|`)).toBeNull();
  });
});
