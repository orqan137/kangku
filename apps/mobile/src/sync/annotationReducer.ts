import {AnnotationOperation, Stroke} from '../types';

export function resolveAnnotationStrokes(
  operations: AnnotationOperation[],
  lectureId: string,
  materialVersionId: string,
  savedStrokes: Stroke[] = [],
) {
  const history = operations.filter(
    operation =>
      operation.lectureId === lectureId &&
      operation.materialVersionId === materialVersionId,
  );
  // An empty board after an undo or clear supersedes any older saved note.
  if (!history.length) {
    return savedStrokes;
  }

  // Replay acknowledged edits first, keeping pending edits in local order.
  if (history.some(operation => operation.serverSequence !== undefined)) {
    history.sort(
      (a, b) =>
        (a.serverSequence ?? Number.MAX_SAFE_INTEGER) -
        (b.serverSequence ?? Number.MAX_SAFE_INTEGER),
    );
  }

  const strokes = new Map<string, Stroke>();
  const seen = new Set<string>();
  for (const operation of history) {
    if (seen.has(operation.id)) {
      continue;
    }
    seen.add(operation.id);
    if (operation.kind === 'stroke.upsert') {
      strokes.set(operation.stroke.id, operation.stroke);
    } else if (operation.kind === 'stroke.delete') {
      strokes.delete(operation.strokeId);
    } else {
      for (const [strokeId, stroke] of strokes) {
        if (stroke.authorId === operation.actorId) {
          strokes.delete(strokeId);
        }
      }
    }
  }

  return [...strokes.values()];
}
