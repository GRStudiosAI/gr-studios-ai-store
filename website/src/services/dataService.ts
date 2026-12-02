import { storeApi, publicStoreApi } from './storeApi';
import { GR_API_BASE } from '../config/api';

import { auth } from './firebase';



export interface Post {
  id?: string;
  authorId: string;
  authorName: string;
  authorHandle?: string;
  authorAvatar?: string;
  authorIsVerified?: boolean;
  content: string;
  imageUrl?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'audio' | 'video';
  mediaAspectRatio?: number;
  likes: number;
  likedBy?: string[];
  allowComments?: boolean;
  createdAt: any;
  isGlobal?: boolean;
  albumId?: string;
  songTitle?: string;
  trackNumber?: number;
  isMovie?: boolean;
  isMusicVideo?: boolean;
  videoCategory?: 'movie' | 'tv_show' | 'anime' | 'cartoon' | 'other';
  movieRating?: string;
  movieDuration?: string;
  targetUserId?: string;
  clanId?: string;
  isApproved?: boolean;
}

export interface Album {
  id?: string;
  title: string;
  authorId: string;
  authorName: string;
  coverUrl: string;
  songIds: string[];
  isGlobal?: boolean;
  createdAt: any;
}

export interface Message {
  id?: string;
  senderId: string;
  senderName: string;
  text: string;
  streamId: string; // Isolated to specific stream
  isSystem?: boolean;
  createdAt: any;
}

export interface Notification {
  id?: string;
  userId: string;
  title: string;
  message: string;
  type: 'alert' | 'system' | 'social';
  read: boolean;
  senderId?: string;
  requestId?: string;
  createdAt: any;
}

export interface Comment {
  id?: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorHandle?: string;
  authorAvatar?: string;
  content: string;
  createdAt: any;
}

export interface FriendRequest {
  id?: string;
  senderId: string;
  receiverId: string;
  status: 'pending' | 'accepted' | 'denied';
  createdAt: any;
}

export interface Friend {
  id?: string;
  users: string[];
  createdAt: any;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  handle?: string;
  photoURL: string;
  bannerURL?: string;
  bio: string;
  level?: number;
  points?: number;
  reputation?: number;
  sector?: string;
  streamerStatus?: 'none' | 'applied' | 'approved' | 'pending_review';
  creator_status?: 'none' | 'pending' | 'approved' | 'rejected' | 'suspended';
  creator_permissions?: string[];
  creator_roles?: string[];
  isVerified?: boolean;
  isAdmin?: boolean;
  isStaff?: boolean;
  isVIP?: boolean;
  shippingAddresses?: any[];
  wishlist?: string[];
  stripeCustomerId?: string;
  updatedAt?: any;
}

export interface DirectMessage {
  id?: string;
  senderId: string;
  senderName: string;
  receiverId: string;
  text: string;
  createdAt: any;
}

export interface Conversation {
  id?: string;
  participants: string[];
  lastMessage?: string;
  lastSenderName?: string;
  updatedAt: any;
}

export interface Report {
  id?: string;
  reporterId: string;
  targetId: string;
  targetType: 'user' | 'post' | 'comment' | 'clan';
  targetName?: string;
  reason: string;
  description?: string;
  status: 'pending' | 'reviewed' | 'resolved';
  createdAt: any;
}

export interface BugReport {
  id?: string;
  reporterId: string;
  title: string;
  description: string;
  status: 'open' | 'in-progress' | 'closed';
  createdAt: any;
}

export interface Block {
  id?: string;
  blockerId: string;
  blockedId: string;
  createdAt: any;
}

export interface StreamerApplication {
  id?: string;
  userId: string;
  userName: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: any;
}

export interface Clan {
  id?: string;
  name: string;
  description: string;
  about?: string;
  rules?: string;
  ownerId: string;
  photoURL?: string;
  bannerURL?: string;
  isPrivate?: boolean;
  memberCount: number;
  createdAt: any;
  updatedAt?: any;
}

export interface ClanMember {
  id?: string;
  clanId: string;
  userId: string;
  role: 'member' | 'officer' | 'owner';
  joinedAt: any;
}

export interface Product {
  id?: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  category: 'Music' | 'Merch' | 'Digital' | 'VIP' | 'Storage';
  imageUrl?: string;
  imageObjectKey?: string;
  imageVariantUrls?: string[];
  imageVariantObjectKeys?: string[];
  downloadObjectKey?: string;
  stock?: number;
  authorId?: string;
  externalUrl?: string;
  zipUrl?: string;
  storageCapacityGB?: number;
  stripeProductId?: string;
  stripePriceId?: string;
  createdAt: any;
}

export interface SubscriptionPlan {
  id?: string;
  name: string;
  description: string;
  price: number;
  interval: 'month' | 'year';
  type: 'recurring' | 'one-time' | 'donation';
  imageUrl?: string;
  isVIP?: boolean;
  stripeProductId?: string;
  stripePriceId?: string;
  createdAt: any;
  updatedAt?: any;
}

export interface Purchase {
  id: string;
  userId: string;
  transactionId: string;
  amount: number;
  currency: string;
  type: string;
  planId: string;
  customerEmail?: string;
  status: string;
  createdAt: any;
}

const cleanData = (data: any) => {
  const clean = { ...data };
  Object.keys(clean).forEach(key => {
    if (clean[key] === undefined) {
      delete clean[key];
    }
  });
  return clean;
};

const notifyStoreUsers = async (
    kind: 'product' | 'plan',
    id: string
): Promise<void> => {
    const result = await storeApi<{
        success: boolean;
        processed: number;
    }>('/admin/notifications/catalog-release', {
        method: 'POST',
        body: JSON.stringify({
            kind,
            id
        })
    });

    if (!result.success) {
        throw new Error(
            'Catalog release notification failed'
        );
    }
};

// Album Services






// Post Services


// Notification Services

// GR_STORE_NOTIFICATIONS_API_CLIENT

function normalizeNotificationDate(value: any): any {
    if (!value) return value;

    const seconds = value.seconds ?? value._seconds;
    const nanoseconds =
        value.nanoseconds ?? value._nanoseconds ?? 0;

    const date = typeof seconds === 'number'
        ? new Date(seconds * 1000 + nanoseconds / 1000000)
        : new Date(value);

    if (Number.isNaN(date.getTime())) {
        return value;
    }

    return {
        seconds: Math.floor(date.getTime() / 1000),
        nanoseconds,
        toDate: () => new Date(date.getTime()),
        toMillis: () => date.getTime()
    };
}

export const subscribeToNotifications = (
    userId: string,
    callback: (notifications: Notification[]) => void
) => {
    let stopped = false;
    let refreshing = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const active = () =>
        !stopped && auth.currentUser?.uid === userId;

    const refresh = async () => {
        if (!active()) return;

        if (refreshing) {
            pending = true;
            return;
        }

        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }

        refreshing = true;

        try {
            const notifications = await storeApi<Notification[]>(
                '/account/notifications'
            );

            if (active()) {
                callback(
                    notifications.map(notification => ({
                        ...notification,
                        createdAt: normalizeNotificationDate(
                            notification.createdAt
                        )
                    }))
                );
            }
        } catch (error) {
            if (active()) {
                console.error(
                    'Notification synchronization failed:',
                    error
                );
            }
        } finally {
            refreshing = false;

            if (active()) {
                const delay = pending ? 0 : 30000;
                pending = false;
                timer = setTimeout(refresh, delay);
            }
        }
    };

    const handleUpdate = () => {
        void refresh();
    };

    window.addEventListener(
        'gr-store-notifications-updated',
        handleUpdate
    );

    void refresh();

    return () => {
        stopped = true;

        if (timer !== null) {
            clearTimeout(timer);
        }

        window.removeEventListener(
            'gr-store-notifications-updated',
            handleUpdate
        );
    };
};

export const markNotificationAsRead = async (
    notificationId: string
) => {
    await storeApi(
        `/account/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: 'PATCH' }
    );

    window.dispatchEvent(
        new CustomEvent('gr-store-notifications-updated')
    );
};

export const deleteNotification = async (
    notificationId: string
) => {
    await storeApi(
        `/account/notifications/${encodeURIComponent(notificationId)}`,
        { method: 'DELETE' }
    );

    window.dispatchEvent(
        new CustomEvent('gr-store-notifications-updated')
    );
};



































// User Profile Services


export const updateProfile = async (
    uid: string,
    updates: Partial<UserProfile>
) => {
    if (auth.currentUser?.uid !== uid) {
        throw new Error('Profile ownership mismatch');
    }

    await storeApi('/account/profile', {
        method: 'PATCH',
        body: JSON.stringify(cleanData(updates))
    });

    window.dispatchEvent(
        new CustomEvent('gr-store-profile-updated')
    );
};





// Chat Services
















// Reporting & Safety Services


export const submitBugReport = async (
    report: Omit<BugReport, 'id' | 'createdAt' | 'status'>
) => {
    const result = await storeApi<{
        success: boolean;
        reportId: string;
        status: 'open';
    }>('/account/bug-reports', {
        method: 'POST',
        body: JSON.stringify({
            reporterId: report.reporterId,
            title: report.title,
            description: report.description
        })
    });

    if (!result.success || !result.reportId) {
        throw new Error('Bug report submission failed');
    }

    return {
        id: result.reportId
    };
};







// Blocking Services








// Clan Services




















// Store Services
export const createProduct = async (
    product: Omit<Product, 'id' | 'createdAt'>
) => {
    const cleanedProduct = cleanData(product);

    const result = await storeApi<{
        success: boolean;
        id: string;
    }>('/admin/products', {
        method: 'POST',
        body: JSON.stringify(cleanedProduct)
    });

    if (!result.success || !result.id) {
        throw new Error('Product creation failed');
    }

    window.dispatchEvent(
        new Event('gr-store-products-updated')
    );

    void notifyStoreUsers('product', result.id).catch(error => {
        console.error(
            'Failed to broadcast new product notification:',
            error
        );
    });

    return { id: result.id };
};

export const updateProduct = async (
    productId: string,
    updates: Partial<Product>
) => {
    const result = await storeApi<{ success: boolean }>(
        `/admin/products/${encodeURIComponent(productId)}`,
        {
            method: 'PATCH',
            body: JSON.stringify(cleanData(updates))
        }
    );

    if (!result.success) {
        throw new Error('Product update failed');
    }

    window.dispatchEvent(
        new Event('gr-store-products-updated')
    );
};

export const deleteProduct = async (
    productId: string
) => {
    const result = await storeApi<{ success: boolean }>(
        `/admin/products/${encodeURIComponent(productId)}`,
        {
            method: 'DELETE'
        }
    );

    if (!result.success) {
        throw new Error('Product deletion failed');
    }

    window.dispatchEvent(
        new Event('gr-store-products-updated')
    );
};


// GR_STORE_PRODUCT_READ_CLIENT

export const subscribeToProducts = (
    callback: (products: Product[]) => void
) => {
    let stopped = false;
    let refreshing = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const refresh = async () => {
        if (stopped) return;

        if (refreshing) {
            pending = true;
            return;
        }

        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }

        refreshing = true;

        try {
            const products = await publicStoreApi<Product[]>(
                '/catalog/products'
            );

            if (!stopped) {
                callback(
                    products.map(product => ({
                        ...product,
                        createdAt: normalizeNotificationDate(
                            product.createdAt
                        )
                    }))
                );
            }
        } catch (error) {
            if (!stopped) {
                console.error(
                    'Product synchronization failed:',
                    error
                );
            }
        } finally {
            refreshing = false;

            if (!stopped) {
                const delay = pending ? 0 : 30000;
                pending = false;
                timer = setTimeout(refresh, delay);
            }
        }
    };

    const handleUpdate = () => {
        void refresh();
    };

    window.addEventListener(
        'gr-store-products-updated',
        handleUpdate
    );

    void refresh();

    return () => {
        stopped = true;

        if (timer !== null) {
            clearTimeout(timer);
        }

        window.removeEventListener(
            'gr-store-products-updated',
            handleUpdate
        );
    };
};

export const getProduct = async (
    productId: string
): Promise<Product | null> => {
    try {
        const product = await publicStoreApi<Product>(
            `/catalog/products/${encodeURIComponent(productId)}`
        );

        return {
            ...product,
            createdAt: normalizeNotificationDate(
                product.createdAt
            )
        };
    } catch (error) {
        if (
            error instanceof Error &&
            error.message === 'Store API request failed: 404'
        ) {
            return null;
        }

        throw error;
    }
};

export const getCustomerPurchases = async (): Promise<Purchase[]> => {
    const purchases = await storeApi<Purchase[]>(
        '/account/purchases'
    );

    return purchases.map(purchase => ({
        ...purchase,
        createdAt: normalizeNotificationDate(
            purchase.createdAt
        )
    }));
};

export const subscribeToPurchases = (
    callback: (purchases: Purchase[]) => void
) => {
    let stopped = false;
    let refreshing = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const ownerUid = auth.currentUser?.uid;

    const active = () =>
        !stopped &&
        Boolean(ownerUid) &&
        auth.currentUser?.uid === ownerUid;

    const refresh = async () => {
        if (!active() || refreshing) return;

        refreshing = true;

        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }

        try {
            const purchases = await storeApi<Purchase[]>(
                '/admin/purchases'
            );

            const normalizedPurchases = purchases.map(purchase => ({
                ...purchase,
                createdAt: normalizeNotificationDate(
                    purchase.createdAt
                )
            }));

            if (active()) {
                callback(normalizedPurchases);
            }
        } catch (error) {
            if (!stopped) {
                callback([]);

                console.error(
                    'Failed to retrieve purchase ledger:',
                    error
                );
            }
        } finally {
            refreshing = false;

            if (active()) {
                timer = setTimeout(() => {
                    void refresh();
                }, 30000);
            }
        }
    };

    const unsubscribeAuth = auth.onAuthStateChanged(user => {
        if (!ownerUid || user?.uid !== ownerUid) {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }

            if (!stopped) {
                callback([]);
            }

            stopped = true;
        }
    });

    if (ownerUid) {
        void refresh();
    } else {
        callback([]);
    }

    return () => {
        stopped = true;

        if (timer !== null) {
            clearTimeout(timer);
        }

        unsubscribeAuth();
    };
};

// Subscription Plan Services
export const createSubscriptionPlan = async (
    plan: Omit<SubscriptionPlan, 'id' | 'createdAt'>
) => {
    const cleanedPlan = cleanData(plan);

    const result = await storeApi<{
        success: boolean;
        id: string;
    }>('/admin/subscription-plans', {
        method: 'POST',
        body: JSON.stringify(cleanedPlan)
    });

    if (!result.success || !result.id) {
        throw new Error('Subscription creation failed');
    }

    window.dispatchEvent(
        new Event('gr-store-subscription-plans-updated')
    );

    void notifyStoreUsers('plan', result.id).catch(error => {
        console.error(
            'Failed to broadcast new plan notification:',
            error
        );
    });

    return { id: result.id };
};

export const updateSubscriptionPlan = async (
    planId: string,
    updates: Partial<SubscriptionPlan>
) => {
    const result = await storeApi<{ success: boolean }>(
        `/admin/subscription-plans/${encodeURIComponent(planId)}`,
        {
            method: 'PATCH',
            body: JSON.stringify(cleanData(updates))
        }
    );

    if (!result.success) {
        throw new Error('Subscription update failed');
    }

    window.dispatchEvent(
        new Event('gr-store-subscription-plans-updated')
    );
};

export const deleteSubscriptionPlan = async (
    planId: string
) => {
    const result = await storeApi<{ success: boolean }>(
        `/admin/subscription-plans/${encodeURIComponent(planId)}`,
        {
            method: 'DELETE'
        }
    );

    if (!result.success) {
        throw new Error('Subscription deletion failed');
    }

    window.dispatchEvent(
        new Event('gr-store-subscription-plans-updated')
    );
};


export const subscribeToSubscriptionPlans = (
    callback: (plans: SubscriptionPlan[]) => void
) => {
    let stopped = false;
    let refreshing = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const refresh = async () => {
        if (stopped || refreshing) return;

        refreshing = true;

        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }

        try {
            const plans = await publicStoreApi<SubscriptionPlan[]>(
                '/catalog/subscription-plans'
            );

            const normalizedPlans = plans.map(plan => ({
                ...plan,
                createdAt: normalizeNotificationDate(
                    plan.createdAt
                )
            }));

            if (!stopped) {
                callback(normalizedPlans);
            }
        } catch (error) {
            if (!stopped) {
                console.error(
                    'Failed to retrieve subscription plans:',
                    error
                );
            }
        } finally {
            refreshing = false;

            if (!stopped) {
                timer = setTimeout(() => {
                    void refresh();
                }, 30000);
            }
        }
    };

    const handleUpdate = () => {
        void refresh();
    };

    window.addEventListener(
        'gr-store-subscription-plans-updated',
        handleUpdate
    );

    void refresh();

    return () => {
        stopped = true;

        if (timer !== null) {
            clearTimeout(timer);
        }

        window.removeEventListener(
            'gr-store-subscription-plans-updated',
            handleUpdate
        );
    };
};
