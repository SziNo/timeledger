import { Component, input } from '@angular/core';

/** A page that comes in a later phase. */
@Component({
  selector: 'app-placeholder',
  template: `
    <h1>{{ title() }}</h1>
    <p>This page comes in phase {{ phase() }}.</p>
  `,
})
export class Placeholder {
  readonly title = input.required<string>();
  readonly phase = input.required<string>();
}
