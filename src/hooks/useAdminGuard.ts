import { useState, useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase";

export function useAdminGuard(): boolean {
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!auth) {
      setIsAdmin(false);
      return;
    }

    let cancelled = false;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user || !user.emailVerified) {
        setIsAdmin(false);
        return;
      }
      user
        .getIdTokenResult()
        .then((tokenResult) => {
          if (!cancelled) {
            setIsAdmin(tokenResult.claims.admin === true);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setIsAdmin(false);
          }
        });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return isAdmin;
}
