import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { QrCode } from '@/components/QrCode';
import { Screen } from '@/components/Screen';
import { InlineError, InlineSuccess, StateView } from '@/components/StateView';
import type { CreatedInvitation, Invitation } from '@/types/models';
import { getServices } from '@/services/registry';
import { colors, radius, spacing } from '@/theme';
import { friendlyError } from '@/utils/errors';
import { formatCountdown, ltr } from '@/utils/format';

type Phase = 'loading' | 'load_error' | 'none' | 'existing' | 'created' | 'consumed' | 'expired';

const INVITATION_POLL_MS = 2_500;

export default function ElderInviteScreen() {
  const services = useMemo(() => getServices(), []);
  const [phase, setPhase] = useState<Phase>('loading');
  const [existing, setExisting] = useState<Invitation | null>(null);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [consumedBy, setConsumedBy] = useState<string | null>(null);
  const [skewMs, setSkewMs] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const polling = useRef(false);
  const returned = useRef(false);

  const load = useCallback(async () => {
    setPhase('loading');
    setLoadError(null);
    setActionError(null);
    try {
      const current = await services.api.getCurrentInvitation();
      const skew = Date.parse(current.serverTime) - Date.now();
      setSkewMs(skew);
      setNow(Date.now());
      const invitation = current.invitation;
      if (!invitation) {
        setPhase('none');
      } else if (invitation.status === 'consumed') {
        setConsumedBy(invitation.consumedBy?.fullName ?? null);
        setPhase('consumed');
      } else if (
        invitation.status === 'active' &&
        Date.parse(invitation.expiresAt) - skew > Date.now()
      ) {
        setExisting(invitation);
        setPhase('existing');
      } else {
        setExisting(invitation);
        setPhase('expired');
      }
    } catch (error) {
      setLoadError(friendlyError(error));
      setPhase('load_error');
    }
  }, [services]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (phase !== 'created' && phase !== 'existing') {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const pollOnce = useCallback(async () => {
    if (polling.current) {
      return;
    }
    polling.current = true;
    try {
      const current = await services.api.getCurrentInvitation();
      const invitation = current.invitation;
      if (!invitation || returned.current) {
        return;
      }
      if (invitation.status === 'consumed') {
        returned.current = true;
        setConsumedBy(invitation.consumedBy?.fullName ?? null);
        setCreated(null);
        setExisting(null);
        setPhase('consumed');
        await services.api.listMyCaregivers().catch(() => undefined);
        router.replace({ pathname: '/elder', params: { linked: '1' } });
      } else if (invitation.status === 'expired' || invitation.status === 'cancelled') {
        setCreated(null);
        setExisting(invitation);
        setPhase('expired');
      }
    } catch {
      // Transient network errors: keep the last known state and retry on the next tick.
    } finally {
      polling.current = false;
    }
  }, [services]);

  // Only poll while this screen is focused and the app is in the foreground; stop on any end state.
  useFocusEffect(
    useCallback(() => {
      if (phase !== 'created' && phase !== 'existing') {
        return;
      }
      let timer: ReturnType<typeof setInterval> | null = null;
      const start = () => {
        if (timer === null) {
          timer = setInterval(() => {
            void pollOnce();
          }, INVITATION_POLL_MS);
        }
      };
      const stop = () => {
        if (timer !== null) {
          clearInterval(timer);
          timer = null;
        }
      };
      if (AppState.currentState === 'active') {
        start();
      }
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') {
          void pollOnce();
          start();
        } else {
          stop();
        }
      });
      return () => {
        stop();
        subscription.remove();
      };
    }, [phase, pollOnce]),
  );

  const targetMs =
    phase === 'created' && created
      ? Date.parse(created.invitation.expiresAt) - skewMs
      : phase === 'existing' && existing
        ? Date.parse(existing.expiresAt) - skewMs
        : null;
  const remaining =
    targetMs === null ? 0 : Math.max(0, Math.ceil((targetMs - now) / 1000));
  const expired =
    phase === 'expired' ||
    ((phase === 'created' || phase === 'existing') && remaining <= 0);

  const create = async () => {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await services.api.createInvitation();
      setCreated(result);
      setSkewMs(Date.parse(result.serverTime) - Date.now());
      setNow(Date.now());
      setPhase('created');
    } catch (error) {
      setActionError(friendlyError(error));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      await services.api.cancelInvitation();
      setCreated(null);
      setExisting(null);
      setPhase('none');
      setNotice('اتلغى الكود، ومبقاش حد يقدر يستخدمه.');
    } catch (error) {
      setActionError(friendlyError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <BackLink label="رجوع" onPress={() => router.back()} />

      <View style={styles.head}>
        <AppText variant="elderTitle">ربط أحد أفراد العيلة</AppText>
        <AppText tone="muted" variant="elderBody">
          اعرض الكود ده على موبايل ابنك أو بنتك عشان يقدروا يتابعوا معاك.
        </AppText>
      </View>

      {notice ? <InlineSuccess message={notice} /> : null}
      {actionError ? <InlineError message={actionError} /> : null}

      {phase === 'loading' ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.teal} size="large" />
          <AppText tone="muted" variant="body">
            بنشوف لو في كود شغال...
          </AppText>
        </View>
      ) : phase === 'load_error' ? (
        <StateView
          action={<Button label="جرّب تاني" onPress={() => void load()} />}
          icon="cloud-offline-outline"
          message="اتأكد إن الإنترنت شغال وجرّب تاني."
          title="مقدرناش نفتح الكود"
          tone="critical"
        />
      ) : expired ? (
        <View style={styles.card}>
          <Ionicons color={colors.warning} name="time-outline" size={54} />
          <AppText align="center" variant="elderTitle">
            الكود خلصت مدته
          </AppText>
          <AppText align="center" tone="muted" variant="elderBody">
            الكود بيفضل شغال 10 دقايق بس. اعمل كود جديد عشان تكمّل الربط.
          </AppText>
          <Button
            label="اعمل كود جديد"
            loading={busy}
            loadingLabel="بنعمل الكود..."
            onPress={() => void create()}
            size="large"
            testID="create-invitation"
          />
        </View>
      ) : phase === 'consumed' ? (
        <View style={styles.card}>
          <Ionicons color={colors.success} name="checkmark-circle" size={54} />
          <AppText align="center" variant="elderTitle">
            الكود اتستخدم
          </AppText>
          <AppText align="center" tone="muted" variant="elderBody">
            {consumedBy
              ? `${consumedBy} بقى معاك في فريق الرعاية.`
              : 'حد من عيلتك استخدم الكود وانضم لفريق الرعاية.'}
          </AppText>
          <Button
            label="اعمل كود جديد"
            loading={busy}
            loadingLabel="بنعمل الكود..."
            onPress={() => void create()}
            size="large"
            testID="create-invitation"
          />
          <Button label="تحديث الحالة" onPress={() => void load()} variant="ghost" />
        </View>
      ) : phase === 'created' && created ? (
        <View style={styles.card}>
          <QrCode value={created.qrPayload} />
          <AppText align="center" tone="muted" variant="label">
            أو اكتب الرمز ده لو الكاميرا مش شغالة
          </AppText>
          <AppText
            accessibilityLabel={`الرمز ${created.manualCode.split('').join(' ')}`}
            align="center"
            style={styles.code}
            variant="elderDisplay"
          >
            {ltr(created.manualCode)}
          </AppText>
          <View style={styles.countdownRow}>
            <Ionicons color={colors.teal} name="time-outline" size={24} />
            <AppText testID="invitation-countdown" variant="elderTitle">
              {ltr(formatCountdown(remaining))}
            </AppText>
          </View>
          <AppText align="center" tone="subtle" variant="caption">
            {`الكود شغال ${Math.round(created.lifetimeSeconds / 60)} دقايق وبس، وبيشتغل مرة واحدة.`}
          </AppText>
          <Button
            label="إلغاء الكود"
            loading={busy}
            onPress={() => void cancel()}
            testID="cancel-invitation"
            variant="secondary"
          />
        </View>
      ) : phase === 'existing' && existing ? (
        <View style={styles.card}>
          <Ionicons color={colors.teal} name="hourglass-outline" size={54} />
          <AppText align="center" variant="elderTitle">
            في كود شغال بالفعل
          </AppText>
          <View style={styles.countdownRow}>
            <Ionicons color={colors.teal} name="time-outline" size={24} />
            <AppText testID="invitation-countdown" variant="elderTitle">
              {ltr(formatCountdown(remaining))}
            </AppText>
          </View>
          <AppText align="center" tone="muted" variant="elderBody">
            عشان الأمان، مش بنعرض الكود تاني بعد ما تقفل الشاشة. لو محتاجه،
            اعمل كود جديد والقديم هيتلغي لوحده.
          </AppText>
          <Button
            label="اعمل كود جديد"
            loading={busy}
            loadingLabel="بنعمل الكود..."
            onPress={() => void create()}
            size="large"
            testID="create-invitation"
          />
          <Button
            disabled={busy}
            label="إلغاء الكود"
            onPress={() => void cancel()}
            testID="cancel-invitation"
            variant="ghost"
          />
        </View>
      ) : (
        <View style={styles.card}>
          <Ionicons color={colors.teal} name="qr-code-outline" size={54} />
          <AppText align="center" variant="elderTitle">
            مفيش كود شغال دلوقتي
          </AppText>
          <AppText align="center" tone="muted" variant="elderBody">
            لو ابنك أو بنتك جنبك دلوقتي، اعمل كود واعرضه لهم.
          </AppText>
          <Button
            label="اعمل كود ربط"
            loading={busy}
            loadingLabel="بنعمل الكود..."
            onPress={() => void create()}
            size="large"
            testID="create-invitation"
          />
        </View>
      )}

      <View style={styles.privacy}>
        <Ionicons color={colors.subtle} name="shield-checkmark-outline" size={18} />
        <AppText style={styles.privacyText} tone="subtle" variant="caption">
          الكود ده بيدي وصول لبياناتك الصحية، فاعرضه بس على اللي تثق فيهم. وتقدر
          تشيل أي حد من فريق الرعاية في أي وقت.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: spacing.xs,
  },
  loading: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.huge,
  },
  card: {
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.lg + 2,
  },
  code: {
    color: colors.deepTeal,
    letterSpacing: 3,
  },
  countdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  privacy: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  privacyText: {
    flex: 1,
  },
});
