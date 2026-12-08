// datetime-local não contém fuso: usa o fuso do dispositivo somente no cliente.
export function localDateToInstant(
  value: string,
  originalInstant?: string | null,
) {
  if (!value) return "";
  const parts =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
      value,
    );
  if (!parts) throw new RangeError("Informe uma data e horário válidos.");
  const [, year, month, day, hour, minute, second = "0", fraction = "0"] =
    parts;
  const date = new Date(value);
  // Impede normalização silenciosa de datas impossíveis e horários inexistentes no fuso.
  if (
    Number(year) < 1 ||
    !Number.isFinite(date.getTime()) ||
    date.getFullYear() !== Number(year) ||
    date.getMonth() + 1 !== Number(month) ||
    date.getDate() !== Number(day) ||
    date.getHours() !== Number(hour) ||
    date.getMinutes() !== Number(minute) ||
    date.getSeconds() !== Number(second) ||
    date.getMilliseconds() !== Number(fraction.padEnd(3, "0"))
  )
    throw new RangeError(
      "Informe uma data e horário válidos no fuso do seu dispositivo.",
    );
  // Na volta do horário de verão, o mesmo horário local pode representar dois instantes.
  // Se os campos não mudaram, preserva o instante originalmente armazenado.
  if (originalInstant) {
    const original = new Date(originalInstant);
    if (
      Number.isFinite(original.getTime()) &&
      original.getFullYear() === Number(year) &&
      original.getMonth() + 1 === Number(month) &&
      original.getDate() === Number(day) &&
      original.getHours() === Number(hour) &&
      original.getMinutes() === Number(minute) &&
      original.getSeconds() === Number(second) &&
      original.getMilliseconds() === Number(fraction.padEnd(3, "0"))
    )
      return original.toISOString();
  }
  return date.toISOString();
}
export function localDateInput(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()))
    throw new RangeError("Prazo armazenado inválido.");
  const local = new Date(
    date.getTime() - date.getTimezoneOffset() * 60000,
  ).toISOString();
  // Preserva a precisão recebida sem adicionar segundos à apresentação de prazos em minutos.
  return local.slice(
    0,
    date.getMilliseconds() ? 23 : date.getSeconds() ? 19 : 16,
  );
}
