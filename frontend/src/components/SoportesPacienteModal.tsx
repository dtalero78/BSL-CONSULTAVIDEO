import { useEffect, useState } from 'react';
import apiService, { SoportePaciente } from '../services/api.service';

/**
 * Documentos que subió el paciente de una teleconsulta de aliado (MOK) antes de su consulta: fotos o
 * PDF de exámenes, fórmulas o historia de otra IPS. Solo los ve el médico asignado; nunca van al
 * aliado. Daniel, 17-dic-2026.
 */
export const SoportesPacienteModal = ({
  isOpen,
  onClose,
  historiaId,
  token,
  soportes,
}: {
  isOpen: boolean;
  onClose: () => void;
  historiaId: string;
  token: string;
  soportes: SoportePaciente[];
}) => {
  const [seleccionado, setSeleccionado] = useState<SoportePaciente | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && !seleccionado && soportes.length) setSeleccionado(soportes[0]);
  }, [isOpen, soportes, seleccionado]);

  useEffect(() => {
    if (!isOpen || !seleccionado) return;
    let vivo = true;
    let creado: string | null = null;
    setCargando(true);
    setError(null);
    setUrl(null);
    apiService
      .getSoportePaciente(historiaId, seleccionado.id, token)
      .then((blob) => {
        if (!vivo) return;
        creado = URL.createObjectURL(new Blob([blob], { type: seleccionado.mime_type }));
        setUrl(creado);
      })
      .catch(() => vivo && setError('No se pudo abrir el documento. Intenta de nuevo.'))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
      if (creado) URL.revokeObjectURL(creado);
    };
  }, [isOpen, seleccionado, historiaId, token]);

  if (!isOpen) return null;
  const esPdf = seleccionado?.mime_type === 'application/pdf';

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[60] p-2 sm:p-4">
      <div className="bg-[#1f2c34] rounded-2xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-gray-700">
          <div>
            <h2 className="text-lg font-bold text-[#00a884]">Documentos del paciente</h2>
            <p className="text-xs text-gray-400 mt-1">Los subió el paciente antes de la consulta. Solo los ve el médico.</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white p-2 rounded-full hover:bg-gray-700 transition" aria-label="Cerrar">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="flex-1 flex flex-col sm:flex-row min-h-0">
          <ul className="sm:w-64 shrink-0 border-b sm:border-b-0 sm:border-r border-gray-700 overflow-y-auto max-h-40 sm:max-h-none">
            {soportes.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => setSeleccionado(s)}
                  className={`w-full text-left px-4 py-3 text-sm break-all transition ${
                    seleccionado?.id === s.id ? 'bg-[#2a3942] text-white' : 'text-gray-300 hover:bg-[#263238]'
                  }`}
                >
                  {s.mime_type === 'application/pdf' ? '📄 ' : '🖼️ '}
                  {s.nombre_archivo}
                  <span className="block text-xs text-gray-500">
                    {new Date(s.creado_at).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex-1 min-h-0 flex items-center justify-center bg-[#111b21]">
            {cargando && <p className="text-gray-400">Abriendo…</p>}
            {error && <p className="text-red-400">{error}</p>}
            {url && !cargando && (esPdf ? (
              <iframe src={url} title={seleccionado?.nombre_archivo} className="w-full h-full bg-white" />
            ) : (
              <img src={url} alt={seleccionado?.nombre_archivo} className="max-w-full max-h-full object-contain" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
