// Qué consultas de video se GRABAN (y por lo tanto se TRANSCRIBEN).
//
// Decisión de negocio (Daniel, 13-dic-2026): sólo las de SIIGO cuyo tipo de examen
// es POST-INCAPACIDAD, RECOMENDACIONES o VALORACIÓN OCUPACIONAL. El resto NO se
// graba. La transcripción no necesita filtro propio: sólo arranca si hay grabación
// en S3 (transcribe.service.getOrStartTranscription).
//
// Match normalizado (minúsculas, sin acentos, sin espacios/guiones/barras) y por
// SUBCADENA, para tolerar las variantes reales de la base: "POST-INCAPACIDAD",
// "Post Incapacidad", "PostIncapacidad", "RECOMENDACIONES", "Recomendaciones",
// "Valoración Ocupacional".

const TIPOS_GRABABLES = ['incapac', 'recomendacion', 'ocupacional'];

export function normalizarTipoExamen(tipo: unknown): string {
  return String(tipo || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s\-_/]/g, '');
}

export function debeGrabarConsulta(codEmpresa: unknown, tipoExamen: unknown): boolean {
  const esSiigo = String(codEmpresa || '').trim().toUpperCase() === 'SIIGO';
  if (!esSiigo) return false;
  const tipo = normalizarTipoExamen(tipoExamen);
  return TIPOS_GRABABLES.some((t) => tipo.includes(t));
}
