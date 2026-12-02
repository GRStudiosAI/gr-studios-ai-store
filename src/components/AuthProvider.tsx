import React, {
    createContext,
    useContext,
    useEffect,
    useState
} from 'react';

import { User, onAuthStateChanged } from 'firebase/auth';
import { auth } from '../services/firebase';
import { storeApi } from '../services/storeApi';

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
        let timer: ReturnType<typeof setTimeout> | null = null;
        let generation = 0;
        let disposed = false;
        let refreshCurrentProfile: (() => Promise<void>) | null = null;
        let refreshing = false;

        // GR_PROFILE_REFRESH_EVENT
        const handleProfileUpdated = () => {
            if (refreshCurrentProfile) {
                void refreshCurrentProfile();
            }
        };

        window.addEventListener(
            'gr-store-profile-updated',
            handleProfileUpdated
        );

        const stopPolling = () => {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
        };

        const unsubscribeAuth = onAuthStateChanged(
            auth,
            async (currentUser) => {
                const session = ++generation;

                refreshCurrentProfile = null;
                refreshing = false;

                stopPolling();
                setUser(currentUser);
                setProfile(null);
                setLoading(Boolean(currentUser));

                if (!currentUser) return;

                const active = () =>
                    !disposed &&
                    session === generation &&
                    auth.currentUser?.uid === currentUser.uid;

                const refreshProfile = async () => {
                    if (!active() || refreshing) return;

                    stopPolling();
                    refreshing = true;

                    try {
                        const data = await storeApi<any>(
                            '/account/profile'
                        );

                        if (active()) {
                            setProfile(data);
                        }
                    } catch (error) {
                        if (active()) {
                            console.error('Profile sync error:', error);
                        }
                    } finally {
                        if (active()) {
                            refreshing = false;
                            setLoading(false);

                            timer = setTimeout(
                                refreshProfile,
                                30000
                            );
                        }
                    }
                };

                try {
                    refreshCurrentProfile = refreshProfile;

                    await storeApi('/account/profile', {
                        method: 'POST'
                    });

                    if (active()) {
                        await refreshProfile();
                    }
                } catch (error) {
                    if (active()) {
                        console.error(
                            'Profile initialization error:',
                            error
                        );

                        setLoading(false);
                    }
                }
            }
        );

        return () => {
            disposed = true;
            refreshCurrentProfile = null;

            window.removeEventListener(
                'gr-store-profile-updated',
                handleProfileUpdated
            );
            generation++;
            stopPolling();
            unsubscribeAuth();
        };
    }, []);

    return (
        <AuthContext.Provider value={{ user, profile, loading }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);