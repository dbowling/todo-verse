// Exports `src/fixtures/sampleData.ts` as JSON shaped for `backend`'s `seed`
// command (DATA_MODEL.md §5.3 field mapping, §5.4 dates/time zones).
//
// Run with Node's built-in TypeScript type stripping (Node >=22.6, on by
// default in the Node 24 this repo pins): `node scripts/export-fixtures.ts <outFile>`.
// No build step, no npm dependency beyond what sampleData.ts already uses.
//
// `mise run seed` / `mise run reset` call this before invoking
// `go run . seed --file <outFile> ...` in `backend/`.

import { writeFileSync } from 'node:fs';
import type { Project, Task } from '../src/models/types.ts';
import { projects, tags, tasks } from '../src/fixtures/sampleData.ts';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Instants (`processedAt`, `deletedAt`, and `created` if ever sent): ISO string, or "" for null. */
function toInstant(d: Date | null): string {
  return d ? d.toISOString() : '';
}

/**
 * Day-only fields (`deadline`, `upcomingAt`): the source Date's *local* calendar day,
 * written as PocketBase-friendly UTC noon (DATA_MODEL §5.4) so no time zone reading the
 * value back ever rounds it to the wrong day. "" for null.
 */
function toDayField(d: Date | null): string {
  if (!d) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 12:00:00.000Z`;
}

function mapSharedFields(item: Task | Project) {
  return {
    id: item.id,
    name: item.name,
    notes: item.notes,
    order: item.order,
    status: item.status,
    when: item.when,
    isDeleted: item.isDeleted,
    deadline: toDayField(item.deadline),
    upcomingAt: toDayField(item.upcomingAt),
    processedAt: toInstant(item.processedAt),
    deletedAt: toInstant(item.deletedAt),
    // `null` (undecided, on purpose: VIEWS_SPEC EM3) <-> "" on the wire.
    importance: item.importance ?? '',
    // `kind` is dropped (implicit in the collection); `createdAt` is dropped
    // (PocketBase manages `created` itself - see DATA_MODEL §6 Outbound).
    tags: item.tagIds
  };
}

const outFile = process.argv[2];
if (!outFile) {
  console.error('usage: node scripts/export-fixtures.ts <outFile>');
  process.exit(1);
}

const data = {
  tags: tags.map(tag => ({ id: tag.id, name: tag.name })),
  projects: projects.map(project => mapSharedFields(project)),
  tasks: tasks.map(task => ({
    ...mapSharedFields(task),
    project: task.projectId ?? '',
    isInbox: task.isInbox,
    subtasks: task.subtasks
  }))
};

writeFileSync(outFile, JSON.stringify(data, null, 2));
console.log(
  `export-fixtures: wrote ${data.tags.length} tags, ${data.projects.length} projects, ` +
    `${data.tasks.length} tasks to ${outFile}`
);
