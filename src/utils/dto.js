export function toDto(doc, fields) {
  if (!doc) return null;
  const raw = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const id = raw.syncId ?? String(raw._id);
  const result = { id };

  if (fields && Array.isArray(fields)) {
    for (const field of fields) {
      if (raw[field] !== undefined) {
        result[field] = raw[field];
      }
    }
  } else {
    for (const [key, value] of Object.entries(raw)) {
      if (key !== '_id' && key !== '__v' && key !== 'syncId') {
        result[key] = value;
      }
    }
  }

  return result;
}
