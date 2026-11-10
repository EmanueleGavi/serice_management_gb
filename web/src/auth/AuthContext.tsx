import { createContext, useContext } from "react";
import type { Api } from "../api/client";
import type { PublicConfig } from "../api/types";
import type { AuthUser } from "./types";

export interface Session {
  user: AuthUser;
  api: Api;
  config: PublicConfig;
  logout: () => void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside SessionContext");
  return s;
}
