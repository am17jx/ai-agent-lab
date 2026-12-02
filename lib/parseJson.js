function parseJson(raw, requiredFields) {
  try {
    const cleaned = raw.replace(/```json|```/g, '').trim();
    const result = JSON.parse(cleaned);

    for (const field of requiredFields) {
      if (result[field] === undefined || result[field] === null || result[field] === '') {
        throw new Error(`الحقل ناقص: ${field}`);
      }
    }

    return result;
  } catch (err) {
    // نرفق الجواب الخام بالخطأ حتى يحفظه runLogger بالسجل
    err.raw = raw;
    throw err;
  }
}

module.exports = { parseJson };
