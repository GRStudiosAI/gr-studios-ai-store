import {
    doc as customerDoc,
    runTransaction as customerTransaction,
    onSnapshot as customerSnapshot,
    serverTimestamp as customerServerTimestamp
} from 'firebase/firestore';

import React, {
    createContext,
    useContext,
    useEffect,
    useState
} from 'react';

import { User, onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../services/firebase';

interface AuthContextType {
    user: User | null;
    profile: any | null;
    loading: boolean;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    profile: null,
    loading: true
});

export const AuthProvider: React.FC<{
    children: React.ReactNode
}> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [profile, setProfile] = useState<any | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let disposed = false;
        let generation = 0;
        let stopProfile: (() => void) | undefined;

        const stopAuth = onAuthStateChanged(
            auth,
            async (currentUser) => {
                const session = ++generation;

                stopProfile?.();
                stopProfile = undefined;

                if (disposed) return;

                setUser(currentUser);
                setProfile(null);
                setLoading(Boolean(currentUser));

                if (!currentUser) return;

                const active = () =>
                    !disposed &&
                    generation === session &&
                    auth.currentUser?.uid === currentUser.uid;

                const reference = customerDoc(
                    db,
                    'users',
                    currentUser.uid
                );

                try {
                    await customerTransaction(
                        db,
                        async (transaction) => {
                            if (!active()) {
                                throw new Error('Session changed.');
                            }

                            const existing =
                                await transaction.get(reference);

                            if (!active()) {
                                throw new Error('Session changed.');
                            }

                            if (existing.exists()) return;

                            const initial: Record<string, any> = {
                                uid: currentUser.uid,
                                displayName: (
                                    currentUser.displayName ||
                                    'Unnamed Customer'
                                ).slice(0, 99),
                                photoURL:
                                    currentUser.photoURL || '',
                                createdAt:
                                    customerServerTimestamp(),
                                updatedAt:
                                    customerServerTimestamp()
                            };

                            if (currentUser.email) {
                                initial.email = currentUser.email;
                            }

                            transaction.set(reference, initial);
                        }
                    );

                    if (!active()) return;

                    stopProfile = customerSnapshot(
                        reference,
                        (snapshot) => {
                            if (!active()) return;

                            if (!snapshot.exists()) {
                                setProfile(null);
                                setLoading(false);
                                return;
                            }

                            const data = snapshot.data();

                            setProfile({
                                uid: currentUser.uid,
                                displayName: data.displayName,
                                email: data.email,
                                handle: data.handle,
                                photoURL: data.photoURL,
                                bannerURL: data.bannerURL,
                                bio: data.bio,
                                sector: data.sector,
                                wishlist: data.wishlist ?? [],
                                shippingAddresses:
                                    data.shippingAddresses ?? [],
                                shippingRevision:
                                    data.shippingRevision ?? 0,
                                shippingSyncStatus:
                                    data.shippingSyncStatus,
                                isAdmin: data.isAdmin === true,
                                isStaff: data.isStaff === true,
                                isVIP: data.isVIP === true,
                                isVerified: data.isVerified === true,
                                stripeCustomerId:
                                    data.stripeCustomerId,
                                createdAt: data.createdAt,
                                updatedAt: data.updatedAt
                            });

                            setLoading(false);
                        },
                        (error) => {
                            if (!active()) return;

                            console.error(
                                'Store profile subscription failed:',
                                error.code
                            );

                            setProfile(null);
                            setLoading(false);
                        }
                    );
                } catch (error) {
                    if (!active()) return;

                    console.error(
                        'Store profile initialization failed.'
                    );

                    setProfile(null);
                    setLoading(false);
                }
            }
        );

        return () => {
            disposed = true;
            generation++;
            stopProfile?.();
            stopAuth();
        };
    }, []);

    return (
        <AuthContext.Provider value={{ user, profile, loading }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);