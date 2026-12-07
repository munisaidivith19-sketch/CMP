import { configureStore } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import authReducer from '../features/authSlice';
import uiReducer from '../features/uiSlice';
import { api } from '../services/api';
import { chatSession } from '../utils/chatSession';

const sessionCache = (store) => (next) => (action) => {
  const before = chatSession(store.getState().auth);
  const result = next(action);
  if (before !== chatSession(store.getState().auth)) store.dispatch(api.util.resetApiState());
  return result;
};

export const store = configureStore({
  reducer: {
    auth: authReducer,
    ui: uiReducer,
    [api.reducerPath]: api.reducer,
  },
  middleware: (getDefault) => getDefault().concat(sessionCache, api.middleware),
});

setupListeners(store.dispatch);
