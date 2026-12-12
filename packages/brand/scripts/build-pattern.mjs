// Gera assets/pattern.svg com ícones da @shyland-dev/ui (Bootstrap Icons, MIT).
// Rodar com `pnpm --filter @tramaki/brand pattern` depois de `pnpm install`.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// A lib é dependência do web; resolve a partir dele (o pacote brand não tem dependências).
const require = createRequire(new URL('../../../apps/web/package.json', import.meta.url));
const icons = await import(pathToFileURL(require.resolve('@shyland-dev/ui/icons')).href);

// Ícones ligados ao produto: wiki, edição, colaboração, revisão, agentes e publicação.
const names = [
  'iconJournalText',
  'iconPencilSquare',
  'iconPeople',
  'iconDiagram3',
  'iconLayers',
  'iconShieldCheck',
  'iconLink45deg',
  'iconChatDots',
  'iconBookmark',
  'iconRobot',
  'iconCloudCheck',
  'iconFeather',
  'iconSearch',
  'iconClockHistory',
  'iconShare',
  'iconStars',
  'iconBook',
  'iconSignpost',
];
const rotations = [-14, 8, -6, 12, -10, 4];
const opacities = [0.26, 0.14, 0.2, 0.12, 0.24, 0.16];

const body = names
  .map((name, i) => {
    const svg = icons[name]?.svg;
    if (!svg) throw new Error(`Ícone não encontrado: ${name}`);
    const inner = svg
      .replace(/<svg[^>]*>/, '')
      .replace('</svg>', '')
      .trim();
    const col = i % 6;
    const row = Math.floor(i / 6);
    const x = col * 60 + (row % 2) * 30 + 8;
    const y = row * 60 + 10;
    const rotation = rotations[col];
    const opacity = opacities[(i + row) % 6];
    return `<g transform="translate(${x} ${y}) rotate(${rotation} 12 12) scale(1.5)" fill-opacity="${opacity}">${inner}</g>`;
  })
  .join('\n  ');

writeFileSync(
  new URL('../assets/pattern.svg', import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180" viewBox="0 0 360 180" fill="#fff">\n  ${body}\n</svg>\n`,
);
console.log(`pattern.svg gerado com ${names.length} ícones`);
