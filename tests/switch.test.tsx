import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Switch } from '../src/components/ui/switch';

test('the visible layer name is part of the switch button in both states', () => {
  for (const checked of [false, true]) {
    const markup = renderToStaticMarkup(<Switch checked={checked}>Hubble</Switch>);
    let label = '';
    new HTMLRewriter()
      .on(`button[type="button"][role="switch"][aria-checked="${checked}"]`, {
        text(chunk) {
          label += chunk.text;
        },
      })
      .transform(markup);
    expect(label).toBe('Hubble');
  }
});
