import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

let configurationError: string | null = null
let supabase: ReturnType<typeof createClient> | null = null

if (!url || !key) {
  configurationError = 'Supabase is not configured. Add the project URL and publishable key to .env.local, then restart the app.'
} else if (key.startsWith('sb_secret_')) {
  configurationError = 'A secret key cannot be used in the browser. Configure the Supabase publishable key instead.'
} else {
  try {
    supabase = createClient(url, key)
  } catch {
    configurationError = 'The Supabase configuration is invalid. Check the project URL and publishable key.'
  }
}

export { configurationError, supabase }
