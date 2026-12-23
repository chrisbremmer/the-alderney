// 3B: too many plants. The grow light never goes off, and there was no room
// left for a tree, so the monstera is wearing the baubles.
import { APT } from '../engine/layout.js';
import * as F from '../kit/furniture.js';

export default {
  id: '3B',
  build(b) {
    const back = -APT.d;
    F.shell(b, { wall: '#6f917c', wallMat: 'paper', side: '#668873', dado: '#41685a', floor: '#a87a50', trim: '#d9c9a3', door: '#c0562f', doorX: 0.35 });

    // Lights first: the four that cast shadows, then the glow-only ones.
    b.group([-2.2, 0, -3.35], 0, () => F.floorLamp(b, 'lamp', { shade: '#f2b45e', power: 1.75 }));
    b.group([1.55, 0, -2.75], 0, () => F.pendant(b, 'kitchen', { shade: '#b8452e', power: 1.35, drop: 0.85 }));
    b.light('grow', { at: [-2.2, 1.72, -1.35], color: '#ff4fa8', power: 0.85 });
    F.stringLights(b, 'string', [[-2.5, 2.62, -4.25], [-1.6, 2.34, -4.3], [-0.7, 2.6, -4.3], [0.4, 2.4, -4.3], [1.4, 2.64, -4.3], [2.5, 2.44, -4.28]], { power: 0.55, bulbs: ['#ffcf83', '#ff9d6b', '#ffe3ae'], at: [-0.5, 2.5, -4.2] });

    // Sitting corner
    b.group([-0.75, 0, -2.2], 0.03, () => F.rug(b, { w: 2.5, d: 1.75, color: '#b8694a' }));
    b.group([-1.05, 0, -3.35], 0, () => F.sofa(b, { w: 1.75, color: '#cf8a3a', cushions: ['#7d2f3b', '#2f6a62'] }));
    b.box([0.62, 0.02, 0.92], { at: [-0.62, 0.45, -3.24], rot: [0.02, 0.1, 0], color: '#e6d9bb', mat: 'knit', r: 0.01, shadow: false });
    b.group([-0.95, 0, -2.2], 0, () => {
      b.cyl(0.42, 0.42, 0.035, { at: [0, 0.36, 0], color: '#5d3a25', mat: 'wood', gloss: 0.5, sides: 30 });
      for (const a of [0.5, 2.6, 4.7]) b.cyl(0.018, 0.014, 0.37, { at: [Math.sin(a) * 0.27, 0, Math.cos(a) * 0.27], color: '#5d3a25', sides: 8 });
      b.group([0.16, 0.395, 0.08], 0.4, () => F.mug(b, '#d9643f'));
      b.group([-0.14, 0.395, -0.05], 0.3, () => { b.box([0.2, 0.028, 0.27], { color: '#28505c', r: 0.004 }); b.box([0.19, 0.022, 0.25], { at: [0.01, 0.028, 0.01], rot: [0, 0.3, 0], color: '#e0b04c', r: 0.004 }); });
      b.group([0.02, 0.395, 0.24], 0, () => F.plant(b, 'cactus', { size: 0.7, potColor: '#efe3c8' }));
    });
    b.group([-1.75, 1.5, back + 0.03], 0, () => F.picture(b, 0.5, 0.64, ['#2f6a62', '#e0b04c', '#c0562f', '#efe0c0'], { seed: 4 }));
    b.group([-1.1, 1.62, back + 0.03], 0, () => F.picture(b, 0.36, 0.46, ['#7d2f3b', '#d9a08a', '#28505c'], { seed: 9 }));

    // The grow shelf against the left wall
    b.group([-2.36, 0, -1.35], Math.PI / 2, () => {
      const fill = [['fern', 'trailing', 'fern'], ['snake', 'cactus', 'rubber'], ['fern', 'trailing', 'cactus'], ['trailing', 'fern', 'trailing']];
      for (const x of [-0.72, 0.72]) for (const z of [-0.15, 0.15]) b.cyl(0.013, 0.013, 1.95, { at: [x, 0, z], color: '#1f1e1c', sides: 6 });
      fill.forEach((row, i) => {
        const y = 0.12 + i * 0.56;
        b.box([1.5, 0.025, 0.36], { at: [0, y, 0], color: '#9a683f', mat: 'wood', cell: 0.14 });
        row.forEach((k, j) => b.group([-0.48 + j * 0.48, y + 0.025, 0.01], j, () => F.plant(b, k, { size: k === 'rubber' ? 0.5 : 0.68, seed: i * 7 + j + 2, potColor: ['#c0562f', '#efe3c8', '#2f6a62', '#d9a441'][(i + j) % 4] })));
        if (i) b.box([1.36, 0.02, 0.05], { at: [0, y - 0.022, 0.05], color: '#ffc4e4', emit: 'grow', glow: 1.1, shadow: false });
      });
    });

    // The decorated monstera, where a tree would go
    b.group([0.62, 0, -2.55], 0.4, () => {
      F.plant(b, 'monstera', { size: 1.3, seed: 5, potColor: '#efe3c8' });
      [['#d8382f', 0.3, 0.72, 0.2], ['#e6b63f', -0.27, 0.86, 0.22], ['#d8382f', 0.05, 1.12, 0.32], ['#3c7f92', -0.18, 1.3, -0.1], ['#e6b63f', 0.25, 1.34, 0.05], ['#3c7f92', 0.12, 0.62, 0.36]].forEach(([c, x, y, z]) => b.ball(0.04, { at: [x * 0.85, y * 0.82, z * 0.85], color: c, gloss: 1, shadow: false }));
    });
    b.group([0.98, 0, -2.2], 0.5, () => { b.box([0.28, 0.2, 0.24], { color: '#b5342c', r: 0.006 }); b.box([0.035, 0.204, 0.244], { color: '#efe0c0', r: 0.002 }); });
    b.group([0.72, 0, -1.98], -0.3, () => { b.box([0.2, 0.12, 0.2], { color: '#2f6a62', r: 0.006 }); b.box([0.204, 0.124, 0.03], { color: '#e0b04c', r: 0.002 }); });

    // Kitchen along the right wall
    b.group([2.28, 0, -2.75], -Math.PI / 2, () => {
      F.counter(b, { w: 1.7, color: '#d9a441', top: '#7a4c2e' });
      b.box([0.42, 0.02, 0.36], { at: [0.35, 0.892, 0], color: '#9aa09c', gloss: 0.9, shadow: false });
      b.tube([[0.35, 0.9, -0.22], [0.35, 1.18, -0.22], [0.35, 1.2, -0.1], [0.35, 1.13, -0.07]], 0.013, { color: '#c9a14a', gloss: 1 });
      b.group([-0.3, 0.9, 0.05], 0.6, () => F.kettle(b, '#2f6a62'));
      b.group([-0.62, 0.9, -0.1], 0, () => F.plant(b, 'fern', { size: 0.6, seed: 12, potColor: '#c0562f' }));
      b.box([1.7, 0.03, 0.24], { at: [0, 1.6, -0.18], color: '#7a4c2e', mat: 'wood', cell: 0.14 });
      [-0.7, -0.52, -0.34].forEach((x, i) => b.group([x, 1.63, -0.16], i, () => F.mug(b, ['#d9643f', '#efe3c8', '#3c7f92'][i])));
      b.group([0.1, 1.63, -0.16], 0, () => F.plant(b, 'trailing', { size: 0.8, seed: 21, potColor: '#efe3c8' }));
      b.group([0.55, 1.63, -0.16], 0, () => F.plant(b, 'trailing', { size: 0.72, seed: 25, potColor: '#c0562f' }));
    });
    b.group([2.22, 0, -4.0], -Math.PI / 2, () => F.fridge(b, { color: '#a9c4b4' }));
    b.group([1.5, 0, -4.05], 0, () => F.plant(b, 'rubber', { size: 1.35, seed: 8, potColor: '#28505c' }));

    // By the window
    b.group([1.75, -0.08, -0.16], 0, () => F.radiator(b, { w: 1.3 }), 0.72);
    b.box([1.2, 0.03, 0.24], { at: [1.85, 0.4, -0.16], color: '#d9c9a3', mat: 'wood' });
    ['fern', 'cactus', 'trailing'].forEach((k, i) => b.group([1.45 + i * 0.4, 0.43, -0.16], i, () => F.plant(b, k, { size: 0.5, seed: 31 + i, potColor: ['#efe3c8', '#d9a441', '#c0562f'][i] })));
    for (const [x, z, s] of [[-1.5, -1.2, 61], [-0.35, -2.7, 65]]) b.group([x, APT.h - 0.75, z], 0, () => { b.tube([[0, 0.2, 0], [0, 0.75, 0]], 0.004, { color: '#d9c9a3', sides: 4 }); F.plant(b, 'trailing', { size: 0.95, seed: s, potColor: '#efe3c8' }); });

    b.spot('sofa', -1.45, -3.18, 0).spot('sofa2', -0.7, -3.18, 0).spot('sink', 1.62, -2.4, Math.PI / 2).spot('shelf', -1.72, -1.35, -Math.PI / 2)
      .spot('tree', 0.05, -2.15, 2.05).spot('window', -0.6, -0.45, 0).spot('rug', -0.1, -1.9, 0);
  },
};
