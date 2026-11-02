import { supabase, deleteFridgeItem, setPantryStaples } from './supabase'

/** What the replay engine calls. Each resolves to { error } like the Supabase client. */
export const syncApi = {
  insertFridge: (row) => supabase.from('fridge_items').insert([row]),
  // select().single() so an edit to a row deleted elsewhere reports "no rows" (PGRST116)
  updateFridge: (id, patch) => supabase.from('fridge_items').update(patch).eq('id', id).select().single(),
  deleteFridge: (id) => deleteFridgeItem(id),
  setStaples:   (userId, staples) => setPantryStaples(userId, staples),
}
