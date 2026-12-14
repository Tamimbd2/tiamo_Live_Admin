import React, { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import { doc, getDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebase";
import toast from "react-hot-toast";

interface AuthContextType {
  user: User | null;
  role: string | null;
  loading: boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setLoading(true);
      if (currentUser) {
        const adminRef = doc(db, "admins", currentUser.uid);
        try {
          const adminDoc = await getDoc(adminRef);

          if (adminDoc.exists() && adminDoc.data().isActive !== false) {
            const data = adminDoc.data();
            setUser(currentUser);
            setRole(data.role);

            // Update lastLoginAt if it was more than 1 minute ago to avoid document write spam
            let shouldUpdate = true;
            if (data.lastLoginAt) {
              const lastLoginDate = typeof data.lastLoginAt.toDate === "function"
                ? data.lastLoginAt.toDate()
                : new Date(data.lastLoginAt);

              if (Date.now() - lastLoginDate.getTime() < 60000) {
                shouldUpdate = false;
              }
            }

            if (shouldUpdate) {
              try {
                await updateDoc(adminRef, {
                  lastLoginAt: serverTimestamp()
                });
              } catch (err) {
                console.error("Error updating lastLoginAt:", err);
              }
            }
          } else {
            // Never create an admin here: app users share this Firebase project,
            // so anyone with an app account can sign in. New admins are added
            // from Admin Management. Deactivated admins are refused too.
            setUser(null);
            setRole(null);
            toast.error("Access denied: this account is not an active admin.");
            await signOut(auth);
          }
        } catch (err) {
          console.error("Error checking admin access:", err);
          setUser(null);
          setRole(null);
          toast.error("Could not check admin access. Please sign in again.");
          await signOut(auth).catch(() => {});
        }
      } else {
        setUser(null);
        setRole(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error("Error signing out: ", error);
      throw error;
    }
  };

  return (
    <AuthContext.Provider value={{ user, role, loading, logout }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
