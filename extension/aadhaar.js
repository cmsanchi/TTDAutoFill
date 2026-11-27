globalThis.formatAadhaar = function (value) {
  const text = String(value ?? '');
  const digits = text.replace(/[\s-]/g, '');
  return /^[0-9]{12}$/.test(digits) ? digits.match(/.{4}/g).join(' ') : text;
};
