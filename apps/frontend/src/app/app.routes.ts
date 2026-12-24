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
      // Each page is its own chunk: the first load carries the frame and the sign-in only.
      { path: 'week', loadComponent: () => import('./week/week-page').then((m) => m.WeekPage) },
      {
        path: 'week/:weekStart',
        loadComponent: () => import('./week/week-page').then((m) => m.WeekPage),
      },
      {
        path: 'approvals',
        loadComponent: () => import('./approvals/approvals-page').then((m) => m.ApprovalsPage),
      },
      {
        path: 'approvals/:id',
        loadComponent: () => import('./approvals/approvals-page').then((m) => m.ApprovalsPage),
      },
      {
        path: 'reports',
        loadComponent: () => import('./reports/reports-page').then((m) => m.ReportsPage),
      },
      { path: 'admin', component: Placeholder, data: { title: 'Administration', phase: 'A7b' } },
      { path: '**', redirectTo: 'week' },
    ],
  },
];
