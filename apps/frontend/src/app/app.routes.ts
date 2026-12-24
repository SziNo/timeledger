import { Routes } from '@angular/router';
import { autoLoginPartialRoutesGuard } from 'angular-auth-oidc-client';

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
      {
        path: 'admin',
        loadComponent: () => import('./admin/admin-page').then((m) => m.AdminPage),
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'members' },
          {
            path: 'members',
            loadComponent: () => import('./admin/members-page').then((m) => m.MembersPage),
          },
          {
            path: 'projects',
            loadComponent: () => import('./admin/projects-page').then((m) => m.ProjectsPage),
          },
          {
            path: 'settings',
            loadComponent: () => import('./admin/settings-page').then((m) => m.SettingsPage),
          },
          {
            path: 'audit',
            loadComponent: () => import('./admin/audit-page').then((m) => m.AuditPage),
          },
        ],
      },
      { path: '**', redirectTo: 'week' },
    ],
  },
];
