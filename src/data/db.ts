import Dexie, { type Table } from 'dexie';
import type { Assignment, Attempt, AudioAsset, Comment, Sentence, TextDoc, User } from './types';

// Demo storage: everything lives in this browser (IndexedDB).
// All reads/writes go through repo.ts, so moving to a server database later
// means re-implementing that one file.
class CoachDB extends Dexie {
  users!: Table<User, string>;
  texts!: Table<TextDoc, string>;
  sentences!: Table<Sentence, string>;
  audio!: Table<AudioAsset, string>;
  assignments!: Table<Assignment, string>;
  attempts!: Table<Attempt, string>;
  comments!: Table<Comment, string>;
  settings!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    super('pronunciation-coach');
    this.version(1).stores({
      users: 'id, &loginId, role',
      texts: 'id, createdAt',
      sentences: 'id, textId, [textId+order]',
      audio: 'id',
      assignments: 'id, textId, createdAt',
      attempts: 'id, assignmentId, studentId, sentenceId, [assignmentId+studentId], [studentId+sentenceId], createdAt',
      comments: 'id, [assignmentId+studentId], createdAt',
      settings: 'key',
    });
  }
}

export const db = new CoachDB();
