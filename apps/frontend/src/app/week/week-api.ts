import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { components } from '../api/schema';

type Schemas = components['schemas'];
export type Week = Schemas['WeeksWeek'];
export type Entry = Schemas['WeeksEntry'];
export type NewEntry = Schemas['WeeksControllerNewEntry'];
export type ChangedEntry = Schemas['WeeksControllerChangedEntry'];
export type Copied = Schemas['WeeksCopied'];
export type SheetState = Schemas['TimesheetsState'];

/** The calls of the week view. The token is added by the interceptor. */
@Injectable({ providedIn: 'root' })
export class WeekApi {
  private readonly http = inject(HttpClient);

  week(weekStart: string): Observable<Week> {
    return this.http.get<Week>(`/api/weeks/${weekStart}`);
  }

  add(entry: NewEntry): Observable<Entry> {
    return this.http.post<Entry>('/api/entries', entry);
  }

  change(id: string, entry: ChangedEntry): Observable<Entry> {
    return this.http.put<Entry>(`/api/entries/${id}`, entry);
  }

  remove(entry: Entry): Observable<void> {
    return this.http.delete<void>(`/api/entries/${entry.id}`, {
      params: { version: entry.version },
    });
  }

  copyPrevious(weekStart: string): Observable<Copied> {
    return this.http.post<Copied>(`/api/weeks/${weekStart}/copy-previous`, null);
  }

  submit(weekStart: string): Observable<SheetState> {
    return this.http.post<SheetState>(`/api/weeks/${weekStart}/submit`, null);
  }

  withdraw(weekStart: string): Observable<SheetState> {
    return this.http.post<SheetState>(`/api/weeks/${weekStart}/withdraw`, null);
  }
}

/** The problem the API answered with (RFC 9457), as far as the week view reads it. */
interface Problem {
  type?: string;
  title?: string;
  detail?: string;
  errors?: { field: string; message: string }[];
}

/** The type of a 409 that means "someone changed it since you read it". */
export const STALE = 'urn:timeledger:problem:stale';

/**
 * The sentence to show for a failed call: the API's detail, and the fields' messages ("minutes:
 * must be at most 1440") when it names fields.
 */
export function problemText(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'The API could not be reached. Try again later.';
    }
    const problem = (error.error ?? {}) as Problem;
    const fields = (problem.errors ?? []).map((e) => `${e.field}: ${e.message}`);
    const text = problem.detail || problem.title;
    if (text) {
      return fields.length > 0 ? `${text} ${fields.join('; ')}` : text;
    }
  }
  return 'Something went wrong. Try again.';
}

/** Someone changed the row first: the view reloads, and the person tries again. */
export function isStale(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    error.status === 409 &&
    (error.error as Problem | null)?.type === STALE
  );
}
