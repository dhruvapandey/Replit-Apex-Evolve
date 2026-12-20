import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { initialInfantry } from '../online/client';
import { Command } from './Command';
import { readSettings } from './preferences';

it.each([false, true])('opens with Infantry and Evolve 1v8 selected (touch: %s)', touch => {
  const html = renderToStaticMarkup(
    <Command touch={touch} infantry={initialInfantry('')} settings={readSettings()}
      setInfantry={vi.fn()} change={vi.fn()} enter={vi.fn()} />,
  );
  const selected = Array.from(html.matchAll(/<button aria-pressed="true">(.+?)<\/button>/g),
    match => match[1].replace(/<[^>]+>/g, '').trim());
  expect(selected).toEqual(['Infantry', 'Evolve 1v8']);
});
