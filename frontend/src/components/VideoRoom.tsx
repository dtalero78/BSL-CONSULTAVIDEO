import { useState, useEffect, useCallback } from 'react';
import apiService from '../services/api.service';
import { useVideoRoom } from '../hooks/useVideoRoom';
import { useBackgroundEffects } from '../hooks/useBackgroundEffects';
import { usePosturalAnalysis } from '../hooks/usePosturalAnalysis';
import { usePupilometriaMedico, usePupilometriaPaciente } from '../hooks/usePupilometria';
import { Participant } from './Participant';
import { VideoControls } from './VideoControls';
import { PosturalAnalysisModal } from './PosturalAnalysisModal';
import { PosturalAnalysisPatient } from './PosturalAnalysisPatient';
import { PupilometriaMedico } from './PupilometriaMedico';
import { PupilometriaPaciente } from './PupilometriaPaciente';
import { MedicalHistoryPanel } from './MedicalHistoryPanel';
import { TenantLogo } from './TenantLogo';
import { primeRemoteAudio } from '../video/remote-audio';
import { esVistaAliado, esOrdenDeAliado } from '../vista-aliado';
import { PantallaAliado, TextoAliado, BotonAliado, AvatarMedico } from './PantallaAliado';

interface SueltaBase {
  nombre: string;
  empresa?: string;
  celular?: string;
  medico?: string;
}

interface VideoRoomProps {
  identity: string;
  roomName: string;
  role?: 'doctor' | 'patient';
  historiaId?: string; // ID de la historia clínica
  documento?: string; // Documento del paciente (para notificaciones en tiempo real)
  medicoCode?: string; // Código del médico (para Socket.io Rooms)
  medicoAlias?: string; // Alias del médico de la sala (lo manda al guardar la pupilometría)
  sueltaBase?: SueltaBase; // Datos base cuando la historia aún no existe (consulta suelta)
  onLeave?: () => void;
}

export const VideoRoom = ({ identity, roomName, role, historiaId, documento, medicoCode, medicoAlias, sueltaBase, onLeave }: VideoRoomProps) => {
  const [isPosturalAnalysisOpen, setIsPosturalAnalysisOpen] = useState(false);
  const [isPupilometriaOpen, setIsPupilometriaOpen] = useState(false);
  const [appendToObservacionesFunc, setAppendToObservacionesFunc] = useState<((text: string) => void) | null>(null);
  // Referencia estable: si fuera una flecha inline, MedicalHistoryPanel re-registraría la función en
  // cada render, eso cambia este estado y vuelve a renderizar → ciclo infinito de renders.
  const registerAppendToObservaciones = useCallback((func: (text: string) => void) => {
    setAppendToObservacionesFunc(() => func);
  }, []);

  const {
    room,
    localParticipant,
    remoteParticipants,
    isConnecting,
    isConnected,
    error,
    connectToRoom,
    disconnectFromRoom,
    toggleAudio,
    toggleVideo,
    isAudioEnabled,
    isVideoEnabled,
    localVideoTrack,
    isRemoteAudioBlocked,
    resumeRemoteAudio,
  } = useVideoRoom({ identity, roomName, role, documento, medicoCode, historiaId });

  const {
    currentEffect,
    isProcessing,
    applyBlur,
    applyVirtualBackground,
    removeEffect,
  } = useBackgroundEffects();

  // Initialize postural analysis
  // El hook siempre está enabled para que Socket.io esté listo
  // Pero el componente del paciente solo se muestra cuando sessionActive es true Y el doctor ha iniciado
  const posturalAnalysis = usePosturalAnalysis({
    roomName,
    doctorIdentity: identity,
    role: role || 'patient',
    enabled: true, // Siempre enabled para mantener conexión Socket.io
  });

  const {
    isConnected: isPosturalAnalysisConnected,
    sessionActive,
    patientConnected,
    latestPoseData,
    hasReceivedFirstFrame,
    startSession,
    endSession,
    sendPoseData,
  } = posturalAnalysis;

  // Pupilometría (Daniel, 15-dic-2026): el médico la pide, el celular del paciente la corre.
  const pupilometria = usePupilometriaMedico({
    roomName,
    historiaId,
    medico: medicoAlias,
    activo: role === 'doctor' && isConnected,
  });
  const pupilometriaPaciente = usePupilometriaPaciente({ roomName, activo: role === 'patient' && isConnected });

  // Aplicar fondo virtual BSL automáticamente al doctor cuando se conecta
  // (mismo fondo por defecto que en DigitalOcean). En Chime se procesa a
  // resolución reducida (ver chime-engine.startVideoTransform) para no
  // desestabilizar la llamada.
  useEffect(() => {
    if (role === 'doctor' && localVideoTrack && currentEffect === 'none') {
      applyVirtualBackground(localVideoTrack, esOrdenDeAliado(historiaId) ? '/fondoVideoSalaAliado.png' : '/fondoVideoSalaDoc.png');
    }
  }, [localVideoTrack]);

  // Para la vista del aliado: si ya estuvo conectado y la llamada se cortó (el médico la cerró o
  // se cayó la red), se le dice que la consulta terminó en vez de mostrarle otra vez "Entrar".
  const [yaConecto, setYaConecto] = useState(false);
  useEffect(() => {
    if (isConnected) setYaConecto(true);
  }, [isConnected]);

  const handleLeave = () => {
    disconnectFromRoom();
    if (role === 'doctor') {
      apiService.endRoom(roomName).catch(() => {});
    }
    onLeave?.();
  };

  const handleApplyBlur = () => {
    if (localVideoTrack) {
      applyBlur(localVideoTrack);
    }
  };

  const handleApplyVirtualBackground = (imageUrl: string) => {
    if (localVideoTrack) {
      applyVirtualBackground(localVideoTrack, imageUrl);
    }
  };

  const handleRemoveEffect = () => {
    if (localVideoTrack) {
      removeEffect(localVideoTrack);
    }
  };

  const handleOpenPosturalAnalysis = () => {
    // Validar que Socket.io esté conectado antes de abrir el modal
    if (!isPosturalAnalysisConnected) {
      alert('⚠️ El sistema de análisis postural aún no está conectado. Por favor espere un momento e intente de nuevo.');
      console.warn('[VideoRoom] Cannot open postural analysis: Socket.io not connected');
      return;
    }
    setIsPosturalAnalysisOpen(true);
  };

  const handleClosePosturalAnalysis = () => {
    if (sessionActive) {
      endSession();
    }
    setIsPosturalAnalysisOpen(false);
  };

  if (error && role === 'patient' && esVistaAliado()) {
    return (
      <PantallaAliado>
        <TextoAliado fuerte>No pudimos conectarte con tu médico</TextoAliado>
        <TextoAliado>{error}</TextoAliado>
        <BotonAliado
          onClick={() => {
            // Desbloquear el audio dentro de ESTE clic (es el que conecta).
            primeRemoteAudio();
            void connectToRoom();
          }}
        >
          Reintentar
        </BotonAliado>
      </PantallaAliado>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#0b141a] flex items-center justify-center p-4">
        <div className="bg-[#1f2c34] rounded-3xl shadow-2xl p-8 sm:p-10 max-w-md w-full">
          <div className="text-center">
            <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h2 className="text-2xl font-semibold text-white mb-3">Error de Conexión</h2>
            <p className="text-gray-400 mb-8">{error}</p>
            <button
              onClick={() => {
                // Desbloquear el audio dentro de ESTE clic (es el que conecta).
                primeRemoteAudio();
                void connectToRoom();
              }}
              className="w-full bg-[#00a884] text-white px-6 py-3 rounded-xl hover:bg-[#008f6f] transition font-semibold"
            >
              Reintentar
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Paciente de un aliado (MOK/Cardif): solo el médico y el botón, sin logo, sala ni usuario.
  // El botón sigue siendo un toque del paciente: ahí se desbloquea el audio (iPhone, WhatsApp).
  // Nombre completo y licencia del médico que manda la plataforma en el link (MOK, 17-dic-2026).
  const parametros = new URLSearchParams(window.location.search);
  const medicoAliado = {
    nombre: (parametros.get('medico_nombre') || '').slice(0, 120),
    licencia: (parametros.get('medico_licencia') || '').slice(0, 120),
  };

  // En la llamada, el paciente de aliado ve el nombre completo del médico, no el alias (MOK, 17-dic).
  const nombreMedicoParaPaciente = role === 'patient' && esVistaAliado() && medicoAliado.nombre ? medicoAliado.nombre : undefined;

  if (!isConnected && role === 'patient' && esVistaAliado()) {
    return (
      <PantallaAliado>
        <AvatarMedico />
        {!yaConecto && <TextoAliado>Tu médico</TextoAliado>}
        {(medicoAliado.nombre || medicoCode) && <TextoAliado fuerte>{medicoAliado.nombre || medicoCode}</TextoAliado>}
        {medicoAliado.licencia && <TextoAliado>Licencia: {medicoAliado.licencia}</TextoAliado>}
        {yaConecto && <TextoAliado>La llamada terminó. Si fue un corte, puedes volver a entrar.</TextoAliado>}
        <BotonAliado
          onClick={() => {
            primeRemoteAudio();
            void connectToRoom();
          }}
          disabled={isConnecting}
        >
          {isConnecting ? 'Conectando...' : yaConecto ? 'Volver a entrar' : 'Entrar a la consulta'}
        </BotonAliado>
      </PantallaAliado>
    );
  }

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-[#0b141a] flex items-center justify-center p-4">
        <div className="bg-[#1f2c34] rounded-3xl shadow-2xl p-8 sm:p-10 max-w-md w-full">
          <div className="text-center">
            <div className="flex justify-center mb-6">
              <TenantLogo />
            </div>

            <h2 className="text-2xl sm:text-3xl font-semibold text-white mb-6">Consulta Video</h2>

            {/* Info de la sala y usuario */}
            <div className="space-y-3 mb-8">
              <div className="bg-[#2a3942] rounded-xl px-4 py-3 text-left">
                <p className="text-xs text-gray-400 mb-1">Sala</p>
                <p className="text-white font-medium">{roomName}</p>
              </div>
              <div className="bg-[#2a3942] rounded-xl px-4 py-3 text-left">
                <p className="text-xs text-gray-400 mb-1">Usuario</p>
                <p className="text-white font-medium">{identity}</p>
              </div>
            </div>

            {/* Botón de unirse */}
            <button
              onClick={() => {
                // Desbloquear el audio dentro de ESTE clic (es el que conecta).
                primeRemoteAudio();
                void connectToRoom();
              }}
              disabled={isConnecting}
              className="w-full bg-[#00a884] text-white px-6 py-3.5 rounded-xl hover:bg-[#008f6f] transition disabled:bg-gray-600 disabled:cursor-not-allowed font-semibold shadow-lg"
            >
              {isConnecting ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Conectando...
                </span>
              ) : (
                'Unirse a la Llamada'
              )}
            </button>

            {/* Footer con icono de seguridad */}
            <div className="mt-6 pt-6 border-t border-gray-700">
              <div className="flex items-center justify-center gap-2 text-xs text-gray-500">
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <span>Conexión segura end-to-end</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const remoteParticipantArray = Array.from(remoteParticipants.values());

  return (
    <div className="min-h-screen bg-[#0b141a] flex">
      {/* El navegador bloqueó el sonido del otro lado (navegador de WhatsApp en
          Android, iPhone). Sin esto el paciente ve al médico pero no lo oye y
          nadie se entera. Cualquier toque lo desbloquea; el botón lo hace obvio. */}
      {isRemoteAudioBlocked && (
        <button
          type="button"
          onClick={resumeRemoteAudio}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-2rem)] max-w-md bg-[#00a884] hover:bg-[#008f6f] text-white font-semibold text-lg px-6 py-4 rounded-2xl shadow-2xl animate-pulse"
        >
          🔊 Toca aquí para escuchar {role === 'patient' ? 'al médico' : 'al paciente'}
        </button>
      )}
      {/* Panel lateral de Historia Clínica - Siempre visible para doctores */}
      {role === 'doctor' && historiaId && (
        <div
          className="fixed top-0 right-0 h-full bg-[#1f2c34] shadow-2xl z-50"
          style={{ width: '450px', maxWidth: '90vw' }}
        >
          <MedicalHistoryPanel
            historiaId={historiaId}
            sueltaBase={sueltaBase}
            onAppendToObservaciones={registerAppendToObservaciones}
            room={room}
            patientConnected={remoteParticipants.size > 0}
          />
        </div>
      )}

      {/* Contenedor principal de la videollamada */}
      <div className="flex-1 flex flex-col">
      {/* Header tipo WhatsApp */}
      <div className="bg-[#1f2c34] px-4 py-3 flex items-center justify-between shadow-lg">
        {/* Back button */}
        <button
          onClick={handleLeave}
          className="text-white p-2 hover:bg-white/10 rounded-full transition"
          aria-label="Volver"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        {/* Logo + Encryption badge */}
        <div className="flex-1 flex items-center justify-center gap-2">
          <TenantLogo className="h-8 w-auto" />
          <div className="flex items-center gap-1 text-xs text-gray-400">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            <span>End-to-end Encrypted</span>
          </div>
        </div>

        {/* Info button */}
        <button
          className="text-white p-2 hover:bg-white/10 rounded-full transition"
          aria-label="Información"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </button>
      </div>

      {/* Video Grid - Full screen with better mobile layout */}
      <div className="flex-1 relative overflow-hidden bg-[#0b141a]">
        {/* Remote participant (large) - ocupa TODO el espacio disponible */}
        {/* Cuando el modal de análisis postural está abierto, el video se muestra flotante */}
        {remoteParticipantArray.length > 0 ? (
          <div className={`
            ${isPosturalAnalysisOpen
              ? 'fixed bottom-20 right-6 w-80 h-60 z-[55] rounded-xl overflow-hidden shadow-2xl border-2 border-green-500'
              : 'absolute inset-0 w-full h-full'
            }
          `}>
            <Participant participant={remoteParticipantArray[0]} nombre={nombreMedicoParaPaciente} />
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-[#0b141a]">
            <div className="text-center">
              <TenantLogo className="h-16 w-auto mx-auto mb-4 opacity-50" />
              <p className="text-gray-500">Esperando participantes...</p>
            </div>
          </div>
        )}

        {/* Local participant (floating) - MÁS GRANDE en móvil */}
        {localParticipant && (
          <div className={`absolute top-3 ${role === 'doctor' ? 'left-3' : 'right-3'} w-36 h-48 sm:w-40 sm:h-56 md:w-32 md:h-48 rounded-2xl overflow-hidden shadow-2xl border-2 border-white/30 z-10`}>
            <Participant participant={localParticipant} isLocal={true} />
          </div>
        )}

        {/* Additional remote participants (if more than 1) */}
        {remoteParticipantArray.length > 1 && (
          <div className="absolute bottom-24 left-0 right-0 px-4 z-10">
            <div className="flex gap-2 justify-center overflow-x-auto pb-2">
              {remoteParticipantArray.slice(1).map((participant) => (
                <div key={participant.sid} className="w-24 h-32 rounded-lg overflow-hidden flex-shrink-0 border-2 border-gray-700">
                  <Participant participant={participant} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Controls tipo WhatsApp */}
      <VideoControls
        isAudioEnabled={isAudioEnabled}
        isVideoEnabled={isVideoEnabled}
        onToggleAudio={toggleAudio}
        onToggleVideo={toggleVideo}
        onLeave={handleLeave}
        showBackgroundControls={role === 'doctor' && !!localVideoTrack}
        onApplyBlur={handleApplyBlur}
        onApplyVirtualBackground={handleApplyVirtualBackground}
        onRemoveEffect={handleRemoveEffect}
        isProcessingBackground={isProcessing}
        currentBackgroundEffect={currentEffect}
        showPosturalAnalysis={role === 'doctor'}
        onOpenPosturalAnalysis={handleOpenPosturalAnalysis}
        showPupilometria={role === 'doctor'}
        onOpenPupilometria={() => setIsPupilometriaOpen(true)}
      />

      {role === 'doctor' && (
        <PupilometriaMedico
          abierto={isPupilometriaOpen}
          onCerrar={() => setIsPupilometriaOpen(false)}
          conectado={pupilometria.conectado}
          pacienteEnLlamada={remoteParticipants.size > 0}
          tieneOrden={!!historiaId && !!medicoAlias}
          fase={pupilometria.fase}
          resultado={pupilometria.resultado}
          errorGuardar={pupilometria.errorGuardar}
          sinConfirmar={pupilometria.sinConfirmar}
          conservada={pupilometria.conservada}
          camaraNoVolvio={pupilometria.camaraNoVolvio}
          onPedir={pupilometria.pedir}
          onCancelar={pupilometria.cancelar}
          onReintentarGuardar={pupilometria.reintentarGuardar}
        />
      )}

      {role === 'patient' && (
        <PupilometriaPaciente
          solicitud={pupilometriaPaciente.solicitud}
          cancelacion={pupilometriaPaciente.cancelacion}
          room={room}
          enviarEstado={pupilometriaPaciente.enviarEstado}
          enviarResultado={pupilometriaPaciente.enviarResultado}
        />
      )}

      {/* Postural Analysis Modal - Only for doctors */}
      {role === 'doctor' && (
        <PosturalAnalysisModal
          isOpen={isPosturalAnalysisOpen}
          onClose={handleClosePosturalAnalysis}
          roomName={roomName}
          sessionActive={sessionActive}
          patientConnected={patientConnected}
          patientInCall={remoteParticipants.size > 0}
          latestPoseData={latestPoseData}
          hasReceivedFirstFrame={hasReceivedFirstFrame}
          onStartSession={startSession}
          onEndSession={endSession}
          onAppendToObservaciones={appendToObservacionesFunc}
        />
      )}

      {/* Postural Analysis Patient - Auto-activates when doctor starts session */}
      {role === 'patient' && sessionActive && (
        <PosturalAnalysisPatient
          onPoseData={sendPoseData}
          isActive={sessionActive}
          // Reusa la cámara de la llamada: pedir una segunda fallaba en móvil.
          sharedStream={room?.getLocalVideoStream() ?? null}
        />
      )}
      </div>
      {/* Cierre del contenedor principal de videollamada */}
    </div>
    // Cierre del contenedor flex principal
  );
};
