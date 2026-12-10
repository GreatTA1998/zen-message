// TEST SUPPORT ONLY (imported by *.test.js, never by the app): the old single-user `reduce(state, action)`
// interface, kept so the existing reducer tests run unchanged against the pure notification modules.
import { buildMessage } from '../delivery.js';
import { OVERRIDE_ALL, OVERRIDE_DEFAULT } from '../notifications/policy.js';
import { reconcile } from '../notifications/reconcile.js';
import { receive, release, rezone, seenContact, setMode, setSchedule, shown } from '../notifications/schedule.js';

export function reduce(state, action) {
  const now = action.now ?? Date.now();
  const none = { state, effects: [] };
  switch (action.type) {
    case 'send': {
      const message = buildMessage(action, now, { visible: false, direction: 'in' });
      const override = action.override ?? (action.notifyAll === true ? OVERRIDE_ALL : OVERRIDE_DEFAULT);
      return message ? receive(state, message, { override, now, offsetMinutes: action.offsetMinutes, releaseAt: action.releaseAt }) : none;
    }
    case 'outgoing': {
      const message = buildMessage(action, now, { visible: true, direction: 'out' });
      return message ? { state: { ...state, messages: [...state.messages, message] }, effects: [] } : none;
    }
    case 'set-mode': return setMode(state, action.mode);
    case 'set-schedule': return setSchedule(state, action.dayHour, action.dayMinute, now, action.offsetMinutes);
    case 'release': return release(state, now);
    case 'shown': return shown(state);
    case 'seen': return seenContact(state, action.contactId);
    case 'rezone': return rezone(state, action.offsetMinutes);
    case 'reconcile': return reconcile(state, action.overrides, now);
    default: return none;
  }
}
