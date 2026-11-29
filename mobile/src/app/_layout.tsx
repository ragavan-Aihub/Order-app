import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

import { CartProvider } from '@/cart/CartContext';
import { ProductFavoritesProvider } from '@/favorites/ProductFavoritesContext';
import { AppDialogHost } from '@/components/AppDialogHost';
import { AppUpdatePrompt } from '@/components/AppUpdatePrompt';
import { ModifyOpeningOverlay } from '@/components/ModifyOpeningOverlay';
import { loadAddressBook } from '@/cart/address-book';
import { loadCart } from '@/cart/cart-storage';
import { OfflineScreen } from '@/components/OfflineScreen';
import { colors, spacing } from '@/config/theme';
import { NetworkProvider } from '@/network/NetworkProvider';
import { NotificationPermissionProvider } from '@/notifications/NotificationPermissionProvider';
import { hasEnteredShop } from '@/nav/shop-entry';
import { captureNotificationLaunchTarget } from '@/notifications/pending-push-deeplink';
import { configureOrderNotificationHandler } from '@/notifications/order-push';
import { isPushAvailable } from '@/notifications/push-runtime';
import { consumeAuthUrl, watchAuthDeepLinks } from '@/services/auth-deeplink';
import { isNetworkFailure } from '@/services/network';
import { queueProductDeepLink, watchProductDeepLinks } from '@/services/product-deeplink';
import { hasStoredSession } from '@/services/supabase';

export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  if (isNetworkFailure(error)) {
    return <OfflineScreen onReload={retry} />;
  }
  const detail = error?.message || String(error);
  return (
    <View style={errorStyles.screen}>
      <Text style={errorStyles.title}>Something went wrong</Text>
      <Text style={errorStyles.message}>{detail}</Text>
      <Pressable onPress={retry} style={errorStyles.button} accessibilityRole="button">
        <Text style={errorStyles.buttonLabel}>Try again</Text>
      </Pressable>
    </View>
  );
}

const errorStyles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: colors.background,
    gap: spacing.md,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },
  message: {
    fontSize: 16,
    lineHeight: 24,
    color: colors.danger,
  },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: 12,
  },
  buttonLabel: {
    color: colors.primaryText,
    fontSize: 16,
    fontWeight: '700',
  },
});

export default function RootLayout() {
  const router = useRouter();
  useEffect(() => {
    loadAddressBook().catch(() => undefined);
    loadCart().catch(() => undefined);
    if (isPushAvailable()) {
      configureOrderNotificationHandler();
      void captureNotificationLaunchTarget();
    }
    const stopAuth = watchAuthDeepLinks((url) => {
      void consumeAuthUrl(url);
    });
    const stopProduct = watchProductDeepLinks((productId) => {
      void (async () => {
        if (hasEnteredShop()) {
          router.push({
            pathname: '/product/[id]',
            params: { id: productId, fromShare: '1' },
          });
          return;
        }
        let session = false;
        try {
          session = await Promise.race([
            hasStoredSession(),
            new Promise<boolean>((resolve) => {
              setTimeout(() => resolve(false), 2500);
            }),
          ]);
        } catch {
          session = false;
        }
        if (session) {
          router.push({
            pathname: '/product/[id]',
            params: { id: productId, fromShare: '1' },
          });
          return;
        }
        queueProductDeepLink(productId);
        router.replace('/');
      })();
    });
    return () => {
      stopAuth();
      stopProduct();
    };
  }, [router]);
  return (
    <SafeAreaProvider>
      <CartProvider>
        <NetworkProvider>
          <ProductFavoritesProvider>
          <NotificationPermissionProvider>
          <StatusBar style="dark" />
          <AppUpdatePrompt />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.text,
              headerTitleStyle: { fontWeight: '700' },
              contentStyle: { backgroundColor: colors.background },
            }}
          >
          <Stack.Screen
            name="index"
            options={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}
          />
          <Stack.Screen name="login" options={{ headerShown: false, title: 'Login' }} />
          <Stack.Screen name="link-phone" options={{ headerShown: false, title: 'Mobile number' }} />
          <Stack.Screen name="auth/callback" options={{ headerShown: false, title: 'Sign in' }} />
          <Stack.Screen name="(shop)" options={{ headerShown: false }} />
          <Stack.Screen name="products" options={{ headerShown: false }} />
          <Stack.Screen name="product/[id]" options={{ headerShown: false, title: 'Product details' }} />
          <Stack.Screen
            name="notification/[id]"
            options={{
              title: 'Notification Center',
              headerStyle: { backgroundColor: colors.background },
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen name="sam" options={{ headerShown: false }} />
          <Stack.Screen name="new-order" options={{ headerShown: false }} />
          <Stack.Screen name="checkout" options={{ title: 'Saved addresses' }} />
          <Stack.Screen name="faqs" options={{ title: 'FAQs' }} />
          <Stack.Screen name="privacy" options={{ title: 'Privacy Policy' }} />
          <Stack.Screen name="address/form" options={{ title: 'Add Address Details' }} />
          <Stack.Screen name="verify" options={{ headerShown: false, title: 'Verify OTP' }} />
          <Stack.Screen name="confirmation" options={{ title: 'Order status' }} />
          <Stack.Screen
            name="order/[id]"
            options={{
              title: 'Order',
              headerStyle: { backgroundColor: colors.background },
              headerShadowVisible: false,
            }}
          />
        </Stack>
          <ModifyOpeningOverlay />
          <AppDialogHost />
          </NotificationPermissionProvider>
          </ProductFavoritesProvider>
        </NetworkProvider>
      </CartProvider>
    </SafeAreaProvider>
  );
}
