// Pruebas unitarias del núcleo TypeScript de rig. Node 22 retira los tipos de
// este módulo (solo sintaxis erasable), sin artefactos ni un runner adicional.
const model = await import('../src/rig/model.ts');
const render = await import('../src/rig/render.ts');

const problems = [];
const check = (label, condition, extra = '') => {
  console.log(`${condition ? 'PASS' : 'FAIL'} · ${label}${extra ? ` → ${extra}` : ''}`);
  if (!condition) problems.push(label);
};
const near = (actual, expected, tolerance = 0.001) => Math.abs(actual - expected) <= tolerance;
const point = (id, x, y, role = 'joint') => ({ id, name: id, x, y, role });

// Migración idempotente de la cadena 1:1 existente.
{
  const bones = [
    { id: 'bone-a', name: 'Brazo', parent: '', x: 100, y: 100, angle: 0, length: 100 },
    { id: 'bone-b', name: 'Antebrazo', parent: 'bone-a', ox: 0, oy: 20, angle: 90, length: 50 },
  ];
  const layers = [{ id: 'layer-a', name: 'Capa A', bind: { boneId: 'bone-a' } }];
  const rig = model.normalizeRig(null, bones, layers);
  check('migración: cada hueso legacy se adapta a inicio/fin con sus conexiones',
    rig.points.length === 4 && rig.connections.length === 3,
    `${rig.points.length} puntos · ${rig.connections.length} conexiones`);
  check('migración: el bind 1:1 conserva una sola capa con varios puntos',
    rig.layers.length === 1 && rig.layers[0].pointIds.length === 2
      && rig.layers[0].primaryPointId === rig.points.find((item) => item.legacyPart === 'root').id,
    JSON.stringify(rig.layers));
  check('migración: no modifica bones ni bind legacy',
    bones[0].length === 100 && layers[0].bind.boneId === 'bone-a');
  const again = model.normalizeRig(rig, bones, layers);
  check('migración: recargar no duplica puntos, conexiones, capas ni associations',
    again.points.length === rig.points.length && again.connections.length === rig.connections.length
      && again.layers.length === 1 && again.layers[0].pointIds.length === 2,
    `${again.points.length}/${again.connections.length}/${again.layers[0].pointIds.length}`);
}

// Grafo con ramificaciones y associations muchas a muchas.
{
  const rig = model.emptyRig();
  ['a', 'b', 'c', 'd'].forEach((id, index) => model.addRigPoint(rig, point(id, index * 50, 100, index === 0 ? 'pivot' : index === 3 ? 'end' : 'joint')));
  model.connectRigPoints(rig, 'a', 'b');
  model.connectRigPoints(rig, 'a', 'c');
  model.connectRigPoints(rig, 'b', 'd');
  check('grafo: admite ramificaciones y puntos intermedios con roles',
    rig.connections.length === 3 && rig.points[0].role === 'pivot'
      && rig.points[1].role === 'joint' && rig.points[3].role === 'end');
  check('grafo: rechaza ciclos y aristas duplicadas sin limitar las ramas',
    model.connectRigPoints(rig, 'd', 'a') === null && model.connectRigPoints(rig, 'a', 'b') === null
      && rig.connections.length === 3);
  model.setPointAssociation(rig, 'layer-1', 'b', true);
  model.setPointAssociation(rig, 'layer-1', 'c', true);
  model.setPointAssociation(rig, 'layer-1', 'd', true);
  model.setPointAssociation(rig, 'layer-1', 'c', true);
  model.setPointAssociation(rig, 'layer-2', 'c', true);
  check('asociaciones: varios puntos por capa no duplican la capa',
    rig.layers.length === 2 && rig.layers[0].pointIds.length === 3
      && model.pointLayerIds(rig, 'c').join(',') === 'layer-1,layer-2');
  check('asociaciones: el punto principal debe pertenecer a la capa',
    model.setPrimaryPoint(rig, 'layer-1', 'c') && !model.setPrimaryPoint(rig, 'layer-1', 'a')
      && rig.layers[0].primaryPointId === 'c');
  model.setPointAssociation(rig, 'layer-1', 'b', false);
  check('asociaciones: eliminar una es libre y reasigna el principal si hace falta',
    !rig.layers[0].pointIds.includes('b') && rig.layers[0].primaryPointId === 'c');
  const joint = model.insertJointOnConnection(rig, rig.connections[0].id, 'middle');
  check('grafo: se puede insertar una articulación en el punto medio',
    Boolean(joint) && joint.x === 25 && joint.y === 100
      && rig.connections.some((connection) => connection.to === 'middle')
      && rig.connections.some((connection) => connection.from === 'middle'));
}

function rigidFixture() {
  const rig = model.emptyRig();
  model.addRigPoint(rig, point('pivot', 100, 100, 'pivot'));
  model.addRigPoint(rig, point('end', 200, 100, 'end'));
  model.setPointAssociation(rig, 'layer', 'pivot', true);
  model.setPointAssociation(rig, 'layer', 'end', true);
  model.setPrimaryPoint(rig, 'layer', 'pivot');
  return { rig, binding: rig.layers[0] };
}

// Rígido: traslación y rotación conservan distancias y el rest pose.
{
  const { rig, binding } = rigidFixture();
  model.moveRigPoint(rig, 'pivot', { x: 130, y: 140 }, 0, binding);
  let positions = model.positionsAtFrame(rig, 0);
  let transform = model.computeRigidTransform(rig, binding, 0);
  check('rígido: mover el pivote traslada todos sus puntos sin deformar',
    near(positions.pivot.x, 130) && near(positions.pivot.y, 140)
      && near(positions.end.x, 230) && near(positions.end.y, 140)
      && near(transform.rotation, 0) && near(transform.currentPivot.x, 130),
    JSON.stringify(positions));
  check('rígido: la traslación no reescribe los puntos base',
    rig.points.find((item) => item.id === 'pivot').x === 100
      && rig.points.find((item) => item.id === 'end').x === 200);
}
{
  const { rig, binding } = rigidFixture();
  model.moveRigPoint(rig, 'end', { x: 100, y: 200 }, 0, binding);
  const positions = model.positionsAtFrame(rig, 0);
  const transform = model.computeRigidTransform(rig, binding, 0);
  const distance = Math.hypot(positions.end.x - positions.pivot.x, positions.end.y - positions.pivot.y);
  check('rígido: arrastrar un extremo gira alrededor del pivote a 90°',
    near(transform.rotation, 90) && near(distance, 100)
      && near(positions.pivot.x, 100) && near(positions.pivot.y, 100),
    `rotación=${transform.rotation} distancia=${distance}`);
}

// Ramas rígidas: FK por conexiones, sin mover los hermanos ni escalar huesos.
{
  const rig = model.emptyRig();
  model.addRigPoint(rig, point('a', 100, 100, 'pivot'));
  model.addRigPoint(rig, point('b', 200, 100, 'joint'));
  model.addRigPoint(rig, point('c', 300, 100, 'end'));
  model.addRigPoint(rig, point('d', 100, 200, 'end'));
  model.connectRigPoints(rig, 'a', 'b');
  model.connectRigPoints(rig, 'b', 'c');
  model.connectRigPoints(rig, 'a', 'd');
  ['a', 'b', 'c', 'd'].forEach((id) => model.setPointAssociation(rig, 'layer', id, true));
  const binding = rig.layers[0];
  model.setPrimaryPoint(rig, 'layer', 'a');
  model.moveRigPoint(rig, 'b', { x: 100, y: 200 }, 0, binding);
  const positions = model.positionsAtFrame(rig, 0);
  const length = (a, b) => Math.hypot(positions[a].x - positions[b].x, positions[a].y - positions[b].y);
  check('ramas: articular b gira b/c alrededor de a y deja intactos a/d',
    near(positions.a.x, 100) && near(positions.a.y, 100)
      && near(positions.b.x, 100) && near(positions.b.y, 200)
      && near(positions.c.x, 100) && near(positions.c.y, 300)
      && near(positions.d.x, 100) && near(positions.d.y, 200),
    JSON.stringify(positions));
  check('ramas: la rotación FK conserva todas las longitudes de conexión',
    near(length('a', 'b'), 100) && near(length('b', 'c'), 100) && near(length('a', 'd'), 100),
    `${length('a', 'b')}/${length('b', 'c')}/${length('a', 'd')}`);
  check('ramas: una pose no lineal no se falsea como transformación global',
    model.computeRigidTransform(rig, binding, 0) === null);
  const pieces = model.computeRigidPieces(rig, binding, 0);
  const sibling = pieces.find((piece) => piece.pointId === 'd');
  const branch = pieces.find((piece) => piece.pointId === 'b');
  check('ramas: el render tiene una pieza local por punto y la hermana queda identidad',
    pieces.length === 4 && near(sibling.rotation, 0)
      && near(sibling.currentPivot.x, sibling.pivot.x) && near(sibling.currentPivot.y, sibling.pivot.y)
      && near(branch.rotation, 90),
    JSON.stringify(pieces));
  const cells = render.rigidVoronoiCells(pieces, 400, 400);
  const area = (polygon) => Math.abs(polygon.reduce((sum, p, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return sum + p.x * next.y - next.x * p.y;
  }, 0)) / 2;
  check('ramas: las regiones rígidas cubren el lienzo sin huecos entre sitios',
    Object.values(cells).every((polygon) => polygon.length >= 3)
      && near(Object.values(cells).reduce((sum, polygon) => sum + area(polygon), 0), 160000, 0.01),
    String(Object.values(cells).reduce((sum, polygon) => sum + area(polygon), 0)));
  const calls = [];
  const context = new Proxy({
    save() { calls.push('save'); }, restore() { calls.push('restore'); },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {},
    translate() {}, rotate() { calls.push('rotate'); },
    scale() { calls.push('scale'); },
    drawImage() { calls.push('drawImage'); },
  }, { set(object, key, value) { object[key] = value; return true; } });
  const drawn = render.drawRigidGeometry(context, {}, pieces, 400, 400);
  check('ramas: el render rígido solo traslada/rota, nunca aplica scale',
    drawn === 4 && calls.filter((call) => call === 'drawImage').length === 4
      && calls.includes('rotate') && !calls.includes('scale'),
    `${drawn} piezas · ${calls.join(',')}`);
}
{
  const rig = model.emptyRig();
  model.addRigPoint(rig, point('main', 0, 0, 'pivot'));
  model.addRigPoint(rig, point('branch', 100, 0, 'pivot'));
  model.addRigPoint(rig, point('leaf', 200, 0, 'end'));
  model.connectRigPoints(rig, 'branch', 'leaf');
  ['main', 'branch', 'leaf'].forEach((id) => model.setPointAssociation(rig, 'layer', id, true));
  const binding = rig.layers[0];
  model.setPrimaryPoint(rig, 'layer', 'main');
  model.moveRigPoint(rig, 'branch', { x: 120, y: 30 }, 0, binding);
  const positions = model.positionsAtFrame(rig, 0);
  check('roles: un pivote raíz no principal traslada solo su rama',
    near(positions.main.x, 0) && near(positions.branch.x, 120) && near(positions.branch.y, 30)
      && near(positions.leaf.x, 220) && near(positions.leaf.y, 30),
    JSON.stringify(positions));
}

// Poses interpoladas y malla no destructiva.
{
  const { rig, binding } = rigidFixture();
  model.captureRigPose(rig, 0);
  model.translateRigPoints(rig, binding.pointIds, { x: 20, y: 40 }, 10);
  const middle = model.positionsAtFrame(rig, 5);
  check('poses: los puntos se interpolan entre fotogramas clave',
    near(middle.pivot.x, 110) && near(middle.pivot.y, 120)
      && near(middle.end.x, 210) && near(middle.end.y, 120),
    JSON.stringify(middle));
}
{
  const rig = model.emptyRig();
  model.addRigPoint(rig, point('a', 0, 0, 'pivot'));
  model.addRigPoint(rig, point('b', 100, 0, 'joint'));
  model.addRigPoint(rig, point('c', 0, 100, 'end'));
  ['a', 'b', 'c'].forEach((id) => model.setPointAssociation(rig, 'layer', id, true));
  const binding = model.setLayerMode(rig, 'layer', 'deform');
  model.setMeshResolution(rig, 'layer', 2, 2);
  model.captureRigPose(rig, 0);
  model.moveRigPoint(rig, 'a', { x: 20, y: 0 }, 10, binding);
  const before = JSON.stringify(rig.points);
  const restMesh = model.computeMeshGeometry(rig, binding, 0, 100, 100);
  const middleMesh = model.computeMeshGeometry(rig, binding, 5, 100, 100);
  check('malla: genera una rejilla triangular interpolada',
    restMesh.vertices.length === 9 && restMesh.triangles.length === 8
      && middleMesh.vertices.some((vertex) => Math.hypot(vertex.destination.x - vertex.source.x, vertex.destination.y - vertex.source.y) > 0.01),
    `${middleMesh.vertices.length} vértices · ${middleMesh.triangles.length} triángulos`);
  check('malla: interpola el desplazamiento al 50% en el control movido',
    near(middleMesh.vertices[0].destination.x, 10) && near(middleMesh.vertices[0].destination.y, 0),
    JSON.stringify(middleMesh.vertices[0]));
  check('malla: calcular la deformación no altera el contenido/rest pose original',
    JSON.stringify(rig.points) === before
      && restMesh.vertices.every((vertex) => near(vertex.source.x, vertex.destination.x) && near(vertex.source.y, vertex.destination.y)));
  model.setPointAssociation(rig, 'layer', 'c', false);
  binding.mesh.pointIds = binding.mesh.pointIds.filter((id) => id !== 'c');
  check('malla: con menos de tres controles no se aplica una deformación ambigua',
    model.computeMeshGeometry(rig, binding, 5, 100, 100) === null);
}

// El clon usado por historial/exportación debe ser profundo.
{
  const { rig } = rigidFixture();
  model.captureRigPose(rig, 0);
  const clone = model.cloneRig(rig);
  clone.points[0].x = 999;
  clone.layers[0].pointIds.length = 0;
  clone.poses[0].positions.pivot.x = 999;
  check('historial: clonar el rig no comparte puntos, associations ni poses',
    rig.points[0].x === 100 && rig.layers[0].pointIds.length === 2
      && rig.poses[0].positions.pivot.x === 100);
}

console.log(problems.length ? `\nPROBLEMAS: ${problems.join(' | ')}` : '\nRIG MODEL OK');
process.exit(problems.length ? 1 : 0);
