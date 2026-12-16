import type { ReactNode } from 'react';

/**
 * Pantallas de fuera de la llamada para el paciente de un aliado (MOK/Cardif): antes de entrar,
 * error de conexión y "saliste". Daniel, 16-dic-2026: tienen que verse igual que la página de
 * bienvenida y términos de la plataforma embebida en Cardif (public/teleconsulta.html de
 * BSL-PLATAFORMA2, `body.embebida`): fondo blanco, letra negra de 16 px y el botón de MOK.
 * La llamada en sí no cambia.
 */
const FUENTE = "'MavenPro', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function PantallaAliado({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-black flex items-center justify-center p-6" style={{ fontFamily: FUENTE }}>
      <div className="text-center max-w-sm w-full">{children}</div>
    </div>
  );
}

export function TextoAliado({ fuerte, children }: { fuerte?: boolean; children: ReactNode }) {
  return <p className={`text-base text-black mb-2 ${fuerte ? 'font-bold' : ''}`}>{children}</p>;
}

export function BotonAliado({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="mx-auto mt-6 flex items-center justify-center h-12 min-w-[124px] px-8 rounded-lg text-base font-semibold text-white bg-[#1D3563] disabled:bg-[#F6F6F6] disabled:text-[#949494] disabled:border disabled:border-[#949494] disabled:cursor-not-allowed"
    >
      {children}
    </button>
  );
}

export function AvatarMedico() {
  return (
    <div className="w-24 h-24 rounded-full bg-[#F6F6F6] flex items-center justify-center mx-auto mb-4" aria-hidden="true">
      <svg className="w-14 h-14 text-[#949494]" fill="currentColor" viewBox="0 0 24 24">
        <path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z" />
      </svg>
    </div>
  );
}
