// Datos de simulación para presentar el sistema: aviso visible mientras están cargados y botones para cargarlos o retirarlos.
// Los registros simulados llevan el código SIM- y se retiran sin tocar los equipos ni los tickets reales.
import { useEffect, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { api } from '../api.js';
import { Confirmar } from './ui.jsx';

export default function Simulacion() {
  const [estado, setEstado] = useState(null);
  const [accion, setAccion] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { api.get('/simulacion').then(setEstado).catch(() => setEstado(null)); }, []);
  if (!estado) return null;

  const ejecutar = async () => {
    setOcupado(true);
    setError('');
    try {
      await api.post(`/simulacion/${accion}`, { confirmacion: accion === 'cargar' ? 'CARGAR' : 'RETIRAR' });
      window.location.reload();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
      setAccion(null);
    }
  };

  return (
    <>
      {estado.cargada ? (
        <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3">
          <FlaskConical size={20} className="text-amber-600" />
          <div className="min-w-0 flex-1 text-sm text-amber-900">
            <span className="font-semibold">Modo simulación.</span> Se muestran {estado.incidencias} tickets, {estado.correos} correos,{' '}
            {estado.auditorias} auditorías y {estado.mantenimientos} mantenimientos simulados (código SIM-). Los equipos reales no se modifican.
          </div>
          <button className="btn-secundario" onClick={() => setAccion('retirar')}>Retirar simulación</button>
        </section>
      ) : (
        <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-slate-300 px-5 py-3">
          <FlaskConical size={20} className="text-slate-400" />
          <div className="min-w-0 flex-1 text-sm text-slate-500">
            Para una presentación puedes cargar datos de simulación (10 semanas de tickets, correos, auditorías y mantenimientos). Se retiran con un clic.
          </div>
          <button className="btn-secundario" onClick={() => setAccion('cargar')}>Cargar simulación</button>
        </section>
      )}
      {error && <div className="text-sm text-red-600">{error}</div>}
      {accion && (
        <Confirmar
          titulo={accion === 'cargar' ? 'Cargar datos de simulación' : 'Retirar datos de simulación'}
          mensaje={accion === 'cargar'
            ? 'Se agregan tickets, correos, avisos, mantenimientos y auditorías simulados (y algunos equipos SIM- si hacen falta para los KPI). Los datos reales no se tocan y los avisos simulados no se envían por correo.'
            : 'Se borran todos los registros marcados como simulación. Los equipos y tickets reales se quedan como están.'}
          textoBoton={ocupado ? 'Procesando…' : accion === 'cargar' ? 'Cargar' : 'Retirar'}
          peligro={accion === 'retirar'}
          ocupado={ocupado}
          onConfirmar={ejecutar}
          onCancelar={() => !ocupado && setAccion(null)}
        />
      )}
    </>
  );
}
