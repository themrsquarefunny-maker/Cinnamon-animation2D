import { useEffect, useMemo, useState } from 'react';
import {
  CircleDot,
  GitBranch,
  Link2,
  MousePointer2,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { RIG_CHANGE_EVENT, RIG_VISIBILITY_EVENT } from '../rig/model';
import type { RigPointRole, RigLayerMode } from '../rig/model';
import { EMPTY_RIG_SNAPSHOT, getRigBridge } from '../rig/bridge';
import type { RigSnapshot, RigTool } from '../rig/bridge';

const READY_EVENT = 'cinnamon:rig-ready';

function useRigSnapshot(): RigSnapshot {
  const [snapshot, setSnapshot] = useState<RigSnapshot>(() => getRigBridge()?.getSnapshot() || EMPTY_RIG_SNAPSHOT);
  useEffect(() => {
    const update = () => {
      const bridge = getRigBridge();
      if (bridge) setSnapshot(bridge.getSnapshot());
    };
    update();
    window.addEventListener(RIG_CHANGE_EVENT, update);
    window.addEventListener(RIG_VISIBILITY_EVENT, update);
    window.addEventListener(READY_EVENT, update);
    return () => {
      window.removeEventListener(RIG_CHANGE_EVENT, update);
      window.removeEventListener(RIG_VISIBILITY_EVENT, update);
      window.removeEventListener(READY_EVENT, update);
    };
  }, []);
  return snapshot;
}

const toolLabels: Record<RigTool, string> = {
  select: 'Arrastra el punto principal para trasladar la capa; una articulación gira su rama alrededor del padre. En deformable, cada punto modifica la malla.',
  add: 'Toca el lienzo para añadir un punto. Se vinculará a la capa seleccionada.',
  connect: 'Toca origen y destino. Un origen puede tener varias ramas; no se permiten ciclos.',
};

const roleLabels: Record<RigPointRole, string> = {
  pivot: 'Pivote',
  joint: 'Articulación',
  end: 'Extremo',
};

function ToolButton({ id, active, label, onClick, children }: {
  id: string;
  active?: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      id={id}
      className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] font-semibold ${active ? 'border-[#e99a7f] bg-[#49332d] text-[#ffc2aa]' : 'border-[#3b3b44] bg-[#24242b] text-[#c8c5cb] hover:bg-[#303038]'}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

export function RigDialog() {
  const snapshot = useRigSnapshot();
  const bridge = getRigBridge();
  const [associationDraft, setAssociationDraft] = useState('');
  const selectedLayer = snapshot.layers.find((layer) => layer.id === snapshot.selectedLayerId) || null;
  const selectedPoint = snapshot.points.find((point) => point.id === snapshot.selectedPointId) || null;
  const binding = selectedLayer?.binding || null;
  const pointNames = useMemo(() => new Map(snapshot.points.map((point) => [point.id, point.name])), [snapshot.points]);
  const availablePoints = snapshot.points.filter((point) => !binding?.pointIds.includes(point.id));

  useEffect(() => setAssociationDraft(''), [snapshot.selectedLayerId]);

  if (!snapshot.open) return null;

  const selectTool = (tool: RigTool) => bridge?.setTool(tool);
  const associatedLayerNames = selectedPoint?.layerIds
    .map((id) => snapshot.layers.find((layer) => layer.id === id)?.name)
    .filter(Boolean) || [];

  return (
    <aside
      id="pointRigPanel"
      className="point-rig-panel absolute bottom-[14px] right-[14px] top-[14px] z-[12] flex w-[min(390px,calc(100%-28px))] flex-col overflow-hidden rounded-[14px] border border-[#45414a] bg-[#1b1b21]/[.98] text-[#e9e5e7] shadow-[0_18px_50px_#0009]"
      role="dialog"
      aria-modal="false"
      aria-labelledby="pointRigTitle"
    >
      <header className="flex items-center gap-3 border-b border-[#37333a] bg-[#222128] px-4 py-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border border-[#75503f] bg-[#3d2c27] text-[#f5b399]">
          <CircleDot size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="pointRigTitle" className="m-0 text-[14px] font-bold">Rig por puntos</h2>
          <p className="m-0 mt-0.5 text-[9px] text-[#a9a2aa]">
            {snapshot.points.length} puntos · {snapshot.connections.length} conexiones · pose {Number(snapshot.frame.toFixed(2))}f
          </p>
        </div>
        <button
          type="button"
          id="pointRigClose"
          className="grid h-8 w-8 place-items-center rounded-lg border-0 bg-transparent text-[#b7afb7] hover:bg-[#383039] hover:text-white"
          aria-label="Cerrar editor de puntos"
          onClick={() => bridge?.setPanelOpen(false)}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="point-rig-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        <section className="mb-3 rounded-[10px] border border-[#38343c] bg-[#222128] p-2.5" aria-label="Herramientas de esqueleto">
          <div className="flex flex-wrap gap-1.5">
            <ToolButton id="rigSelectToolBtn" label="Seleccionar" active={snapshot.tool === 'select'} onClick={() => selectTool('select')}>
              <MousePointer2 size={13} aria-hidden="true" />
            </ToolButton>
            <ToolButton id="rigAddPointBtn" label="Punto" active={snapshot.tool === 'add'} onClick={() => selectTool('add')}>
              <Plus size={13} aria-hidden="true" />
            </ToolButton>
            <ToolButton id="rigConnectToolBtn" label="Conectar" active={snapshot.tool === 'connect'} onClick={() => selectTool('connect')}>
              <Link2 size={13} aria-hidden="true" />
            </ToolButton>
            <ToolButton id="rigAddChildBtn" label="Hijo" onClick={() => bridge?.addChild()}>
              <GitBranch size={13} aria-hidden="true" />
            </ToolButton>
          </div>
          <p id="rigToolHint" className="mb-0 mt-2 text-[9px] leading-[1.45] text-[#a39ba4]">{toolLabels[snapshot.tool]}</p>
        </section>

        <section className="mb-3" aria-labelledby="rigLayersTitle">
          <div className="mb-2 flex items-center justify-between">
            <h3 id="rigLayersTitle" className="m-0 text-[10px] font-bold uppercase tracking-[.12em] text-[#b9b1b9]">Capas · una fila por capa</h3>
            <span className="text-[9px] text-[#8f8792]">{snapshot.layers.length}</span>
          </div>
          <div id="rigLayersList" className="flex max-h-40 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {snapshot.layers.map((layer) => {
              const selected = layer.id === snapshot.selectedLayerId;
              const count = layer.binding?.pointIds.length || 0;
              return (
                <button
                  type="button"
                  key={layer.id}
                  data-rig-layer-id={layer.id}
                  className={`flex min-h-11 items-center gap-2 rounded-lg border bg-[#222128] px-2.5 py-2 text-left ${selected ? 'bg-[#302628]' : 'border-[#39353e] hover:bg-[#2b272e]'}`}
                  style={{ borderColor: selected ? layer.color : undefined }}
                  aria-pressed={selected}
                  onClick={() => bridge?.selectLayer(layer.id)}
                >
                  <span className="h-7 w-1 shrink-0 rounded-full" style={{ backgroundColor: layer.color }} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-[11px] font-semibold">{layer.name}</strong>
                    <small className="block text-[9px] text-[#9e96a0]">
                      {count} {count === 1 ? 'punto' : 'puntos'} · {layer.binding?.mode === 'deform' ? 'deformable' : 'rígido'}
                      {layer.legacyBoneId ? ' · legacy adaptado' : ''}
                    </small>
                  </span>
                  <span className="text-[15px]" style={{ color: layer.color }} aria-hidden="true">{selected ? '●' : '○'}</span>
                </button>
              );
            })}
          </div>
        </section>

        {selectedLayer && (
          <section id="rigSelectedLayer" data-layer-id={selectedLayer.id} className="mb-3 rounded-[10px] border border-[#3d3740] bg-[#222128] p-3" aria-labelledby="rigAssociationsTitle">
            <h3 id="rigAssociationsTitle" className="m-0 text-[11px] font-bold">Puntos de “{selectedLayer.name}”</h3>
            <label className="mt-2.5 flex items-center gap-2 text-[10px] text-[#b7afb7]">
              <span className="flex-1">Sistema</span>
              <select
                id="rigLayerMode"
                className="rig-select rounded-md border border-[#45404a] bg-[#191920] px-2 py-1.5 text-[10px] text-[#eee8eb]"
                value={binding?.mode || 'rigid'}
                onChange={(event) => bridge?.setLayerMode(selectedLayer.id, event.target.value as RigLayerMode)}
              >
                <option value="rigid">Rígido</option>
                <option value="deform">Deformable · malla</option>
              </select>
            </label>
            <p className="mb-2 mt-2 text-[9px] leading-[1.45] text-[#9f96a0]">
              {binding?.mode === 'deform'
                ? 'Interpolación por malla sobre una copia; el dibujo original no se modifica.'
                : 'Traslación/rotación global desde el punto principal; las articulaciones mueven solo su rama, sin escala.'}
            </p>
            <div id="rigAssociatedPoints" className="flex flex-col gap-1.5">
              {binding?.pointIds.map((pointId) => {
                const point = snapshot.points.find((item) => item.id === pointId);
                if (!point) return null;
                const primary = binding.primaryPointId === pointId;
                const selected = snapshot.selectedPointId === pointId;
                return (
                  <div key={pointId} className={`flex items-center gap-1 rounded-lg border p-1 ${selected ? 'border-[#b77762] bg-[#342729]' : 'border-[#3b3540] bg-[#1c1c22]'}`} data-associated-point={pointId}>
                    <button
                      type="button"
                      className="rig-point-select min-w-0 flex-1 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-[10px] text-[#ddd5dc] hover:bg-[#302a31]"
                      data-point-id={pointId}
                      onClick={() => bridge?.selectPoint(pointId)}
                    >
                      <span className="block truncate font-semibold">{point.name}</span>
                      <small className="text-[8px] text-[#958c97]">{roleLabels[point.role]} · {Math.round(point.x)}, {Math.round(point.y)}</small>
                    </button>
                    <button
                      type="button"
                      className="h-8 w-8 rounded-md border-0 bg-transparent text-[15px] text-[#e7bd6f] hover:bg-[#3a332b]"
                      data-primary-point={pointId}
                      aria-pressed={primary}
                      title={primary ? 'Punto principal de transformación' : 'Hacer punto principal'}
                      aria-label={`${primary ? 'Punto principal' : 'Hacer principal'}: ${point.name}`}
                      onClick={() => bridge?.setPrimaryPoint(selectedLayer.id, pointId)}
                    >{primary ? '★' : '☆'}</button>
                    <button
                      type="button"
                      className="grid h-8 w-8 place-items-center rounded-md border-0 bg-transparent text-[#a79da8] hover:bg-[#412b2d] hover:text-[#ff9f92]"
                      data-remove-association={pointId}
                      aria-label={`Desvincular ${point.name}`}
                      title="Eliminar solo esta asociación"
                      onClick={() => bridge?.setAssociation(selectedLayer.id, pointId, false)}
                    ><Trash2 size={13} aria-hidden="true" /></button>
                  </div>
                );
              })}
              {!binding?.pointIds.length && <p className="m-0 py-2 text-[10px] text-[#8f8692]">Esta capa todavía no tiene puntos asociados.</p>}
            </div>
            <div className="mt-2 flex gap-1.5">
              <select
                id="rigAssociationPointSelect"
                className="rig-select min-w-0 flex-1 rounded-md border border-[#45404a] bg-[#191920] px-2 py-1.5 text-[10px] text-[#eee8eb]"
                value={associationDraft}
                aria-label="Punto para asociar"
                onChange={(event) => setAssociationDraft(event.target.value)}
              >
                <option value="">Añadir asociación…</option>
                {availablePoints.map((point) => <option key={point.id} value={point.id}>{point.name}</option>)}
              </select>
              <button
                type="button"
                id="rigAddAssociationBtn"
                className="rounded-md border border-[#6f5145] bg-[#3c2d29] px-2.5 text-[10px] font-semibold text-[#f2b39c] disabled:opacity-40"
                disabled={!associationDraft}
                onClick={() => {
                  if (!associationDraft) return;
                  bridge?.setAssociation(selectedLayer.id, associationDraft, true);
                  setAssociationDraft('');
                }}
              >Asociar</button>
            </div>
          </section>
        )}

        <section className="mb-3 rounded-[10px] border border-[#3d3740] bg-[#222128] p-3" aria-labelledby="rigPointTitle">
          <h3 id="rigPointTitle" className="m-0 text-[11px] font-bold">Punto seleccionado</h3>
          {selectedPoint ? (
            <div className="mt-2">
              <strong className="text-[11px] text-[#f0e7eb]">{selectedPoint.name}</strong>
              <p id="rigPointLayers" className="mb-2 mt-1 text-[9px] leading-[1.45] text-[#b7adb7]">
                Pertenece a: {associatedLayerNames.length ? associatedLayerNames.join(', ') : 'ninguna capa (sin asociación)'}
              </p>
              <label className="flex items-center gap-2 text-[10px] text-[#b7afb7]">
                <span className="flex-1">Función</span>
                <select
                  id="rigPointRole"
                  className="rig-select rounded-md border border-[#45404a] bg-[#191920] px-2 py-1.5 text-[10px] text-[#eee8eb]"
                  value={selectedPoint.role}
                  onChange={(event) => bridge?.setPointRole(event.target.value as RigPointRole)}
                >
                  <option value="pivot">Pivote</option>
                  <option value="joint">Articulación</option>
                  <option value="end">Extremo</option>
                </select>
              </label>
              <button
                type="button"
                id="rigDeletePointBtn"
                className="mt-2 flex min-h-8 w-full items-center justify-center gap-1.5 rounded-md border border-[#59383a] bg-[#302225] text-[10px] text-[#e89a91] hover:bg-[#412a2d]"
                onClick={() => bridge?.deletePoint()}
              ><Trash2 size={12} aria-hidden="true" /> Eliminar punto y conexiones</button>
            </div>
          ) : <p className="mb-0 mt-2 text-[9px] text-[#948b96]">Selecciona un punto en el panel o en el lienzo para consultar sus capas.</p>}
        </section>

        <section className="mb-3" aria-labelledby="rigConnectionsTitle">
          <h3 id="rigConnectionsTitle" className="m-0 mb-2 text-[10px] font-bold uppercase tracking-[.12em] text-[#b9b1b9]">Conexiones y articulaciones</h3>
          <div id="rigConnectionsList" className="flex flex-col gap-1.5">
            {snapshot.connections.map((connection) => (
              <div key={connection.id} className="flex items-center gap-1 rounded-lg border border-[#39343d] bg-[#202026] p-1.5" data-connection-id={connection.id}>
                <span className="min-w-0 flex-1 truncate px-1 text-[9px] text-[#c5bdc5]" title={`${pointNames.get(connection.from)} → ${pointNames.get(connection.to)}`}>
                  {pointNames.get(connection.from) || connection.from} <span className="text-[#e49a7f]">→</span> {pointNames.get(connection.to) || connection.to}
                </span>
                <button
                  type="button"
                  className="rounded-md border border-[#494049] bg-[#2b272e] px-2 py-1 text-[9px] text-[#d2c8d0] hover:bg-[#3a323b]"
                  data-insert-joint={connection.id}
                  onClick={() => bridge?.insertJoint(connection.id)}
                >+ Articulación</button>
                <button
                  type="button"
                  className="grid h-7 w-7 place-items-center rounded-md border-0 bg-transparent text-[#9e939e] hover:bg-[#412b2d] hover:text-[#ff9f92]"
                  data-delete-connection={connection.id}
                  aria-label="Eliminar conexión"
                  onClick={() => bridge?.deleteConnection(connection.id)}
                ><Trash2 size={12} aria-hidden="true" /></button>
              </div>
            ))}
            {!snapshot.connections.length && <p className="m-0 text-[9px] text-[#8f8692]">Sin conexiones. Usa “Conectar” o “+ Hijo”.</p>}
          </div>
        </section>

        <section className="rounded-[10px] border border-[#3d3740] bg-[#222128] p-3" aria-labelledby="rigTransformTitle">
          <div className="flex items-center justify-between gap-2">
            <h3 id="rigTransformTitle" className="m-0 text-[11px] font-bold">Transformación de la pose</h3>
            <span className="text-[9px] text-[#9e95a0]">{snapshot.poseCount} {snapshot.poseCount === 1 ? 'clave' : 'claves'}</span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-1.5" role="group" aria-label="Desplazar puntos de la capa">
            {([
              ['up', '↑', 0, -8], ['left', '←', -8, 0], ['right', '→', 8, 0], ['down', '↓', 0, 8],
            ] as const).map(([direction, glyph, dx, dy]) => (
              <button
                type="button"
                key={direction}
                data-rig-nudge={direction}
                className="min-h-8 rounded-md border border-[#453e47] bg-[#2a262d] text-[14px] text-[#ddd3db] hover:bg-[#3a3139] disabled:opacity-35"
                disabled={!binding?.pointIds.length}
                onClick={() => bridge?.translate(dx, dy)}
              >{glyph}</button>
            ))}
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
            <button type="button" data-rig-rotate="-15" className="min-h-8 rounded-md border border-[#453e47] bg-[#2a262d] text-[10px] text-[#ddd3db] disabled:opacity-35" disabled={!binding?.pointIds.length} onClick={() => bridge?.rotate(-15)}>−15°</button>
            <button type="button" data-rig-rotate="15" className="min-h-8 rounded-md border border-[#453e47] bg-[#2a262d] text-[10px] text-[#ddd3db] disabled:opacity-35" disabled={!binding?.pointIds.length} onClick={() => bridge?.rotate(15)}>+15°</button>
            <button type="button" id="rigResetPoseBtn" className="flex min-h-8 items-center justify-center gap-1 rounded-md border border-[#453e47] bg-[#2a262d] text-[9px] text-[#ddd3db] disabled:opacity-35" disabled={!binding?.pointIds.length} onClick={() => bridge?.resetPose()}>
              <RotateCcw size={11} aria-hidden="true" /> Restablecer
            </button>
          </div>
          {binding?.mode === 'deform' && (
            <div className="mt-3 border-t border-[#3b3540] pt-2.5">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[9px] text-[#aaa0ab]">Columnas
                  <input id="rigMeshColumns" type="number" min="2" max="16" value={binding.mesh.columns} className="rig-select mt-1 w-full rounded-md border border-[#45404a] bg-[#191920] px-2 py-1.5 text-[10px] text-[#eee8eb]" onChange={(event) => bridge?.setMeshResolution(selectedLayer?.id || '', Number(event.target.value), binding.mesh.rows)} />
                </label>
                <label className="text-[9px] text-[#aaa0ab]">Filas
                  <input id="rigMeshRows" type="number" min="2" max="16" value={binding.mesh.rows} className="rig-select mt-1 w-full rounded-md border border-[#45404a] bg-[#191920] px-2 py-1.5 text-[10px] text-[#eee8eb]" onChange={(event) => bridge?.setMeshResolution(selectedLayer?.id || '', binding.mesh.columns, Number(event.target.value))} />
                </label>
              </div>
              <p className="mb-0 mt-2 text-[9px] leading-[1.45] text-[#a79da8]">
                {binding.mesh.pointIds.length >= 3 ? `${binding.mesh.pointIds.length} controles interpolan la malla.` : 'Asocia al menos 3 puntos para deformar; hasta entonces se usa el fallback rígido.'}
              </p>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
