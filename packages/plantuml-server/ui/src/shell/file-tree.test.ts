import { describe, expect, it } from 'vitest';

import type { DocumentMeta } from '../documents/types';
import {
  ancestorsOf,
  buildTree,
  filterDocuments,
  folderPaths,
} from './file-tree';

const doc = (path: string): DocumentMeta => {
  const slash = path.lastIndexOf('/');
  const file = path.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  return {
    id: path,
    name: file.slice(0, dot),
    folder: slash === -1 ? '' : path.slice(0, slash),
    ext: file.slice(dot),
    updatedAt: 0,
  };
};

const docs = [
  'sequence.puml',
  'legacy.wsd',
  'aws/etl.puml',
  'architecture/context.puml',
  'architecture/sub/deep.puml',
  'shared/style.iuml',
  'notes/item10.puml',
  'notes/item2.puml',
  'notes/Item1.puml',
].map(doc);

describe('buildTree', () => {
  it('nests folders, folders and files in natural order, with counts', () => {
    const tree = buildTree(docs);
    expect(tree.count).toBe(9);
    expect(tree.folders.map((f) => f.name)).toEqual([
      'architecture',
      'aws',
      'notes',
      'shared',
    ]);
    expect(tree.files.map((f) => f.id)).toEqual([
      'legacy.wsd',
      'sequence.puml',
    ]);
    const architecture = tree.folders[0];
    expect(architecture?.count).toBe(2);
    expect(architecture?.folders[0]?.path).toBe('architecture/sub');
    const notes = tree.folders.find((f) => f.name === 'notes');
    expect(notes?.files.map((f) => f.name)).toEqual([
      'Item1',
      'item2',
      'item10',
    ]);
  });

  it('handles an empty list', () => {
    expect(buildTree([])).toMatchObject({ count: 0, folders: [], files: [] });
  });
});

describe('folderPaths / ancestorsOf', () => {
  it('lists every folder below the root', () => {
    expect(folderPaths(buildTree(docs))).toEqual([
      'architecture',
      'architecture/sub',
      'aws',
      'notes',
      'shared',
    ]);
  });

  it('expands a folder path into its ancestors', () => {
    expect(ancestorsOf('a/b/c')).toEqual(['a', 'a/b', 'a/b/c']);
    expect(ancestorsOf('')).toEqual([]);
  });
});

describe('filterDocuments', () => {
  const ids = (query: string) => filterDocuments(docs, query).map((d) => d.id);

  it('returns everything for an empty query', () => {
    expect(ids('  ')).toHaveLength(docs.length);
  });

  it('ranks name prefix, then name contains, then folder-only', () => {
    // Within a rank: natural order of folder + name, root files first.
    expect(ids('e')).toEqual([
      'aws/etl.puml',
      'legacy.wsd',
      'sequence.puml',
      'architecture/context.puml',
      'architecture/sub/deep.puml',
      'notes/Item1.puml',
      'notes/item2.puml',
      'notes/item10.puml',
      'shared/style.iuml',
    ]);
    expect(ids('arch')).toEqual([
      'architecture/context.puml',
      'architecture/sub/deep.puml',
    ]);
  });

  it('matches every word anywhere in folder + name + extension', () => {
    expect(ids('arch deep')).toEqual(['architecture/sub/deep.puml']);
    expect(ids('.iuml')).toEqual(['shared/style.iuml']);
    expect(ids('wsd')).toEqual(['legacy.wsd']);
    expect(ids('ITEM1')).toEqual(['notes/Item1.puml', 'notes/item10.puml']);
  });

  it('does not match draft ids (only folder + name)', () => {
    const draft: DocumentMeta = {
      id: '0f1e2d3c-uuid',
      name: 'My draft',
      updatedAt: 0,
    };
    expect(filterDocuments([draft], 'uuid')).toEqual([]);
    expect(filterDocuments([draft], 'draft')).toEqual([draft]);
  });
});
