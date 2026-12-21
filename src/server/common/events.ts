import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export interface AvailabilityEvent {
  clubId: number;
  courtId: number;
  kind:
    | 'booked'
    | 'cancelled'
    | 'rescheduled'
    | 'blocked'
    | 'unblocked'
    | 'checked-in'
    | 'no-show'
    | 'waitlist-promoted'
    | 'court-created'
    | 'court-removed'
    | 'court-restored';
  at: string;
}

/** Hub de disponibilidade em tempo real, servido por SSE em /api/events/availability. */
@Injectable()
export class AvailabilityHub {
  readonly stream = new Subject<AvailabilityEvent>();

  publish(event: Omit<AvailabilityEvent, 'at'>): void {
    this.stream.next({ ...event, at: new Date().toISOString() });
  }
}
