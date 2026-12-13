/** Lists only the last three digits; the rest never reaches the DOM. */
export function maskPhone(phone: string | undefined): string {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '')
  if (!digits) return ''
  return `•••••${digits.slice(-3)}`
}
