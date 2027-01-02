'use client';

import React, { createContext, useContext, useReducer, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { UserData, LifeEvent, AppPhase } from '@/types';
import {
  readStoredText,
  saveUserData,
  loadUserData,
  clearUserData,
  loadDamagedData,
  discardDamagedData,
  DamagedData,
} from '@/utils/localStorage';
import { clearBackupRecord } from '@/utils/backup';
import { removeLink } from '@/utils/wallpaperLink';
import { requestPersistence } from '@/utils/storageProtection';
import { withNote } from '@/utils/notes';
import { useToday } from '@/utils/useToday';
import { mapDateRangeToWeeks, resolveOngoing } from '@/utils/dateCalculations';
import { MAX_EVENTS } from '@/utils/limits';

/** Everything the setup form edits: the calendar minus its milestones and notes. */
export type Profile = Omit<UserData, 'events' | 'notes'>;

interface LifeDataState {
  userData: UserData | null;
  currentPhase: AppPhase;
  isLoading: boolean;
  /** The original of saved data that could not all be read, if there is one. */
  damaged: DamagedData | null;
  /** The browser refused the last save, so what is on screen is not stored. */
  saveFailed: boolean;
}

type LifeDataAction =
  | { type: 'SET_USER_DATA'; payload: UserData }
  | { type: 'SET_PHASE'; payload: AppPhase }
  | { type: 'ADD_EVENT'; payload: Omit<LifeEvent, 'id' | 'startWeekNumber' | 'endWeekNumber'> }
  | { type: 'UPDATE_EVENT'; payload: LifeEvent }
  | { type: 'UPDATE_PROFILE'; payload: Profile }
  | { type: 'SET_NOTE'; payload: { weekNumber: number; text: string } }
  | { type: 'RESTORE_EVENT'; payload: { event: LifeEvent; index: number } }
  | { type: 'DELETE_EVENT'; payload: string }
  | { type: 'LOAD_DATA'; payload: { userData: UserData | null; damaged: DamagedData | null } }
  | { type: 'SYNC_DATA'; payload: { userData: UserData | null; damaged: DamagedData | null } }
  | { type: 'DISCARD_DAMAGED' }
  | { type: 'SAVED'; payload: boolean }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'CLEAR_DATA' };

const initialState: LifeDataState = {
  userData: null,
  currentPhase: 'setup',
  isLoading: true,
  damaged: null,
  saveFailed: false,
};

function lifeDataReducer(state: LifeDataState, action: LifeDataAction): LifeDataState {
  switch (action.type) {
    case 'SET_USER_DATA':
      return {
        ...state,
        userData: action.payload,
        // A first calendar, whether typed in, imported or copied from a share
        // link, is past the setup step.
        currentPhase: state.userData ? state.currentPhase : 'events',
      };
    case 'SET_PHASE':
      return {
        ...state,
        currentPhase: action.payload,
      };
    case 'ADD_EVENT': {
      if (!state.userData || state.userData.events.length >= MAX_EVENTS) return state;

      const weekRange = mapDateRangeToWeeks(
        state.userData.birthDate,
        action.payload.startDate,
        action.payload.endDate
      );

      const newEvent: LifeEvent = {
        ...action.payload,
        id: crypto.randomUUID(),
        startWeekNumber: weekRange.startWeek,
        endWeekNumber: weekRange.endWeek,
      };

      return {
        ...state,
        userData: {
          ...state.userData,
          events: [...state.userData.events, newEvent],
        },
      };
    }
    case 'UPDATE_EVENT': {
      if (!state.userData) return state;

      return {
        ...state,
        userData: {
          ...state.userData,
          events: state.userData.events.map(event =>
            event.id === action.payload.id ? action.payload : event
          ),
        },
      };
    }
    case 'UPDATE_PROFILE': {
      if (!state.userData) return state;
      const { birthDate } = action.payload;

      // Milestones keep their dates; the week numbers shown beside them are
      // relative to the birth date, so they move with it.
      return {
        ...state,
        userData: {
          ...action.payload,
          notes: state.userData.notes,
          events: state.userData.events.map(event => {
            const weekRange = mapDateRangeToWeeks(birthDate, event.startDate, event.endDate);
            return { ...event, startWeekNumber: weekRange.startWeek, endWeekNumber: weekRange.endWeek };
          }),
        },
      };
    }
    case 'SET_NOTE': {
      if (!state.userData) return state;
      const { weekNumber, text } = action.payload;
      const { birthDate, notes } = state.userData;
      return { ...state, userData: { ...state.userData, notes: withNote(birthDate, notes, weekNumber, text) } };
    }
    case 'RESTORE_EVENT': {
      // Undo of a delete. Another tab may have brought it back already.
      const { event, index } = action.payload;
      if (!state.userData || state.userData.events.some(e => e.id === event.id)) return state;
      // Back where it was: order decides which of two equal milestones owns a
      // shared square, and the order of the list and the legend.
      const events = [...state.userData.events];
      events.splice(Math.min(Math.max(index, 0), events.length), 0, event);
      return { ...state, userData: { ...state.userData, events } };
    }
    case 'DELETE_EVENT': {
      if (!state.userData) return state;

      return {
        ...state,
        userData: {
          ...state.userData,
          events: state.userData.events.filter(
            event => event.id !== action.payload
          ),
        },
      };
    }
    case 'LOAD_DATA':
      return {
        ...state,
        userData: action.payload.userData,
        damaged: action.payload.damaged,
        currentPhase: action.payload.userData ? 'events' : 'setup',
        isLoading: false,
      };
    case 'SYNC_DATA': {
      // Changed in another tab. Stay on the page that is open, unless the
      // calendar has just appeared or gone.
      const { userData, damaged } = action.payload;
      const appeared = !state.userData && userData;
      return {
        ...state,
        userData,
        damaged,
        currentPhase: !userData ? 'setup' : appeared ? 'events' : state.currentPhase,
      };
    }
    case 'DISCARD_DAMAGED':
      return { ...state, damaged: null };
    case 'SAVED':
      return state.saveFailed === !action.payload ? state : { ...state, saveFailed: !action.payload };
    case 'SET_LOADING':
      return {
        ...state,
        isLoading: action.payload,
      };
    case 'CLEAR_DATA':
      return {
        ...initialState,
        isLoading: false,
      };
    default:
      return state;
  }
}

interface LifeDataContextType {
  state: LifeDataState;
  setUserData: (userData: UserData) => void;
  setPhase: (phase: AppPhase) => void;
  addEvent: (event: Omit<LifeEvent, 'id' | 'startWeekNumber' | 'endWeekNumber'>) => void;
  updateEvent: (event: LifeEvent) => void;
  updateProfile: (profile: Profile) => void;
  deleteEvent: (eventId: string) => void;
  restoreEvent: (event: LifeEvent, index: number) => void;
  setNote: (weekNumber: number, text: string) => void;
  clearData: () => void;
  /** Another person's calendar, laid over this one. In memory only. */
  comparison: UserData | null;
  setComparison: (other: UserData | null) => void;
  discardDamaged: () => void;
}

const LifeDataContext = createContext<LifeDataContextType | undefined>(undefined);

export function LifeDataProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(lifeDataReducer, initialState);

  const [comparison, setComparison] = useState<UserData | null>(null);

  /** The stored text this tab last read or wrote; anything else is news. */
  const lastSeen = useRef<string | null>(null);

  // Load data from localStorage on mount
  useEffect(() => {
    lastSeen.current = readStoredText();
    const userData = loadUserData(); // first: it is what sets damaged data aside
    dispatch({ type: 'LOAD_DATA', payload: { userData, damaged: loadDamagedData() } });
  }, []);

  // Save data to localStorage whenever userData changes
  useEffect(() => {
    if (state.userData && !state.isLoading) {
      dispatch({ type: 'SAVED', payload: saveUserData(state.userData) });
      lastSeen.current = readStoredText();
    }
  }, [state.userData, state.isLoading]);

  // Every save writes the whole calendar, so a tab holding an old copy would
  // undo what another tab had added. The storage event covers tabs that are
  // running; the other two cover tabs that were frozen and missed it.
  useEffect(() => {
    const sync = () => {
      const text = readStoredText();
      if (text === lastSeen.current) return;
      lastSeen.current = text;
      const userData = loadUserData();
      dispatch({ type: 'SYNC_DATA', payload: { userData, damaged: loadDamagedData() } });
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('storage', sync);
    window.addEventListener('pageshow', sync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('pageshow', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const setUserData = (userData: UserData) => {
    dispatch({ type: 'SET_USER_DATA', payload: userData });
  };

  const setPhase = (phase: AppPhase) => {
    dispatch({ type: 'SET_PHASE', payload: phase });
  };

  const addEvent = (event: Omit<LifeEvent, 'id' | 'startWeekNumber' | 'endWeekNumber'>) => {
    dispatch({ type: 'ADD_EVENT', payload: event });
    requestPersistence();
  };

  const updateEvent = (event: LifeEvent) => {
    dispatch({ type: 'UPDATE_EVENT', payload: event });
  };

  const updateProfile = (profile: Profile) => {
    dispatch({ type: 'UPDATE_PROFILE', payload: profile });
  };

  const deleteEvent = (eventId: string) => {
    dispatch({ type: 'DELETE_EVENT', payload: eventId });
  };

  const restoreEvent = (event: LifeEvent, index: number) => {
    dispatch({ type: 'RESTORE_EVENT', payload: { event, index } });
  };

  const setNote = (weekNumber: number, text: string) => {
    dispatch({ type: 'SET_NOTE', payload: { weekNumber, text } });
  };

  const clearData = () => {
    // The save effect only ever writes, and skips a null calendar, so storage
    // has to be cleared here or the calendar comes back on the next load.
    clearUserData();
    clearBackupRecord();
    // "Clears all your data" includes the copy a live wallpaper keeps on the
    // server. If it cannot be reached now, the delete is retried on later visits.
    void removeLink();
    setComparison(null);
    lastSeen.current = null;
    dispatch({ type: 'CLEAR_DATA' });
  };

  const discardDamaged = () => {
    discardDamagedData();
    dispatch({ type: 'DISCARD_DAMAGED' });
  };

  // Everything downstream sees ongoing milestones ending today.
  const today = useToday();
  const current = useMemo(() => {
    const { userData } = state;
    if (!userData) return state;
    const events = resolveOngoing(userData.birthDate, userData.events, today);
    return events === userData.events ? state : { ...state, userData: { ...userData, events } };
  }, [state, today]);

  return (
    <LifeDataContext.Provider
      value={{
        state: current,
        setUserData,
        setPhase,
        addEvent,
        updateEvent,
        updateProfile,
        deleteEvent,
        restoreEvent,
        setNote,
        clearData,
        comparison,
        setComparison,
        discardDamaged,
      }}
    >
      {children}
    </LifeDataContext.Provider>
  );
}

export function useLifeData() {
  const context = useContext(LifeDataContext);
  if (context === undefined) {
    throw new Error('useLifeData must be used within a LifeDataProvider');
  }
  return context;
}
