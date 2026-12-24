import { Routes } from '@angular/router';
import { autoLoginPartialRoutesGuard } from 'angular-auth-oidc-client';
import { Placeholder } from './pages/placeholder';

/**
 * Every page needs a signed-in user: without tokens in memory (a new tab, a reload), the guard
 * sends the browser to the identity provider, which still has a session and sends it straight
 * back. Which pages a role sees is decided by the API (403); the menu only hides the others.
 */
export const routes: Routes = [
  {
    path: '',
    canActivateChild: [autoLoginPartialRoutesGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'week' },
      { path: 'week', component: Placeholder, data: { title: 'My week', phase: 'A6b' } },
      { path: 'approvals', component: Placeholder, data: { title: 'Approvals', phase: 'A7' } },
      { path: 'reports', component: Placeholder, data: { title: 'Reports', phase: 'A7' } },
      { path: 'admin', component: Placeholder, data: { title: 'Administration', phase: 'A7' } },
      { path: '**', redirectTo: 'week' },
    ],
  },
];
