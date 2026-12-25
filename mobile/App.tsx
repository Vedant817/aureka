import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowUp,
  CreditCard,
  Info,
  Mic,
  MoreVertical,
  PhoneOff,
  ShieldCheck,
  Square,
  TrendingUp,
  Wallet,
} from 'lucide-react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import {
  DEFAULT_API_BASE,
  getApiBase,
  mobileApi,
  setApiBase,
  storeCallToken,
} from './src/api';
import { ConfirmActionSheet } from './src/components/ConfirmActionSheet';
import { MenuSheet } from './src/components/MenuSheet';
import { OtpKeypadSheet } from './src/components/OtpKeypadSheet';
import { ReceiptSheet } from './src/components/ReceiptSheet';
import { VoiceOrb, type OrbPhase } from './src/components/VoiceOrb';
import { colors, radius, spacing } from './src/theme';
import type { CustomerSummary, Lang, OutcomeView, SessionSnapshot, TurnResult } from './src/types';

interface ChatBubble {
  id: string;
  role: 'caller' | 'bot';
  text: string;
  outcome?: OutcomeView;
}

const QUICK_PROMPTS = [
  { label: 'Block a card', text: 'I misplaced my debit card, please block it temporarily', Icon: CreditCard },
  { label: 'Check balance', text: 'Check my savings balance', Icon: Wallet },
  { label: 'FD & RD rates', text: 'What is the 1 year senior citizen FD interest rate?', Icon: TrendingUp },
  { label: 'Card options', text: 'What type of credit cards does AU Bank have?', Icon: Info },
] as const;

function AUrekaMobileApp() {
  const [apiBase, setApiBaseState] = useState(DEFAULT_API_BASE);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [selectedLine, setSelectedLine] = useState('+919000000001');
  const [lang, setLang] = useState<Lang>('en');
  const [largeText, setLargeText] = useState(false);
  const [simpleLanguage, setSimpleLanguage] = useState(false);
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [bubbles, setBubbles] = useState<ChatBubble[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpAttemptsLeft, setOtpAttemptsLeft] = useState<number | null>(null);
  const [apiBaseError, setApiBaseError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [receipt, setReceipt] = useState<OutcomeView | null>(null);
  const [chunkCount, setChunkCount] = useState<number | null>(null);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);
  const recordTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const bootstrap = useCallback(async () => {
    try {
      const savedBase = await getApiBase();
      setApiBaseState(savedBase);
      const [h, dir] = await Promise.allSettled([mobileApi.health(), mobileApi.customers()]);
      if (h.status === 'fulfilled') {
        setChunkCount(h.value.kbProvenance?.chunkCount ?? null);
      }
      if (dir.status === 'fulfilled') {
        const list = dir.value.customers ?? [];
        setCustomers(list);
        setSelectedLine((cur) => (list.length > 0 && !list.some((c) => c.mobile === cur) ? list[0]!.mobile : cur));
      }
    } catch {
      // Quiet boot — user can switch server URL in Menu sheet
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (bubbles.length > 0) {
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [bubbles.length]);

  const activeCustomer = useMemo(
    () => customers.find((c) => c.mobile === (snapshot?.mobile ?? selectedLine)),
    [customers, selectedLine, snapshot?.mobile],
  );

  const syncFromSnapshot = useCallback(async (sid: string) => {
    const next = await mobileApi.callState(sid);
    setSnapshot(next);
  }, []);

  const appendTurn = useCallback((callerText: string | null, res: TurnResult) => {
    const added: ChatBubble[] = [];
    if (callerText) {
      // Defense-in-depth (Rule 4): never fall back to raw caller text if it contains 4+ contiguous digits
      const safeCaller =
        res.callerScrubbed || callerText.replace(/\b\d{4,}\b/g, '[REDACTED]');
      added.push({ id: `c-${res.turn}-${Date.now()}`, role: 'caller', text: safeCaller });
    }
    if (res.botSpeak) {
      added.push({
        id: `b-${res.turn}-${Date.now()}`,
        role: 'bot',
        text: res.botSpeak,
        outcome: res.outcomes.at(-1),
      });
    }
    setBubbles((prev) => [...prev, ...added]);

    // Keep inline feedback inside OtpKeypadSheet synced with gateway OTP outcomes
    const lastOutcome = res.outcomes.at(-1);
    if (res.pendingStage !== 'otp') {
      setOtpError(null);
      setOtpAttemptsLeft(null);
    } else if (lastOutcome?.ruleId === 'OTP_MISMATCH') {
      setOtpError("That code didn't match. Please try again.");
      setOtpAttemptsLeft(typeof lastOutcome.otpAttemptsLeft === 'number' ? lastOutcome.otpAttemptsLeft : null);
    } else if (lastOutcome?.ruleId === 'OTP_EXPIRED_REISSUED') {
      setOtpError('That code expired — a fresh code was sent.');
      setOtpAttemptsLeft(null);
    } else if (lastOutcome?.ruleId === 'RULE_4_SPOKEN_SECRET') {
      setOtpError('Never type or speak codes in chat. Previous code was cancelled; use this keypad only.');
      setOtpAttemptsLeft(null);
    } else if (lastOutcome?.ruleId === 'OTP_KEYPAD_REQUIRED') {
      setOtpError('Please enter the 6-digit code on this keypad.');
    } else if (lastOutcome?.ruleId === 'AUTH_READ_SCOPED_OTP' || lastOutcome?.ruleId === 'AUTH_OTP_REQUIRED') {
      setOtpError(null);
      setOtpAttemptsLeft(null);
    }
  }, []);

  const startCall = useCallback(
    async (initialPrompt?: string) => {
      if (busy) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      setBusy(true);
      setErrorMsg(null);
      try {
        const started = await mobileApi.startCall(selectedLine, lang, simpleLanguage);
        await storeCallToken(started.snapshot.callToken);
        setSnapshot(started.snapshot);
        setBubbles([{ id: `greet-${Date.now()}`, role: 'bot', text: started.greeting }]);
        if (initialPrompt) {
          const turn = await mobileApi.sendUtterance(started.snapshot.sessionId, initialPrompt);
          appendTurn(initialPrompt, turn);
          await syncFromSnapshot(started.snapshot.sessionId);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start call.');
      } finally {
        setBusy(false);
      }
    },
    [appendTurn, busy, lang, selectedLine, simpleLanguage, syncFromSnapshot],
  );

  const resetExpiredCall = useCallback((msg: string) => {
    setSnapshot(null);
    setBubbles([]);
    setInput('');
    setOtpError(null);
    setOtpAttemptsLeft(null);
    setErrorMsg(msg);
    void storeCallToken(undefined);
  }, []);

  const isExpiredCallError = (msg: string) => /no longer on the server|SESSION_NOT_FOUND/i.test(msg);

  const sendUtterance = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || !snapshot || busy) return;
      setBusy(true);
      setErrorMsg(null);
      setInput('');
      try {
        const turn = await mobileApi.sendUtterance(snapshot.sessionId, clean);
        appendTurn(clean, turn);
        await syncFromSnapshot(snapshot.sessionId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Message failed. Check connection.';
        if (isExpiredCallError(msg)) resetExpiredCall('This call expired on the server. Tap Start call to begin again.');
        else setErrorMsg(msg);
      } finally {
        setBusy(false);
      }
    },
    [appendTurn, busy, resetExpiredCall, snapshot, syncFromSnapshot],
  );

  const stopAndSendRecording = useCallback(async () => {
    if (recordTimer.current) { clearTimeout(recordTimer.current); recordTimer.current = null; }
    try { await audioRecorder.stop(); } catch { /* already stopped */ }
    const uri = audioRecorder.uri;
    if (!snapshot) return;
    if (!uri) { setErrorMsg('No audio was captured. You can type instead.'); return; }
    setBusy(true);
    setErrorMsg(null);
    try {
      const blob = await (await fetch(uri)).blob();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const s = String(reader.result ?? '');
          resolve(s.includes(',') ? s.slice(s.indexOf(',') + 1) : s);
        };
        reader.onerror = () => reject(reader.error ?? new Error('Could not read recording'));
        reader.readAsDataURL(blob);
      });
      if (!base64) throw new Error('Empty recording');
      const turn = await mobileApi.sendAudio(snapshot.sessionId, base64);
      appendTurn(turn.callerScrubbed?.trim() ? turn.callerScrubbed : '(voice message)', turn);
      await syncFromSnapshot(snapshot.sessionId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice message failed. Check connection.';
      if (isExpiredCallError(msg)) resetExpiredCall('This call expired on the server. Tap Start call to begin again.');
      else setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  }, [audioRecorder, snapshot, appendTurn, syncFromSnapshot, resetExpiredCall]);

  const toggleMic = useCallback(async () => {
    if (busy) return;
    if (recorderState.isRecording) { void stopAndSendRecording(); return; }
    // Rule 4: never capture voice while an OTP step is pending — spoken
    // digits must never enter the audio path. Same gate as the text input.
    if (!snapshot || snapshot.pendingStage === 'otp') return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const perm = await requestRecordingPermissionsAsync().catch(() => null);
    if (!perm?.granted) {
      setErrorMsg('Microphone permission denied — you can type instead.');
      return;
    }
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      recordTimer.current = setTimeout(() => { void stopAndSendRecording(); }, 15_000);
    } catch {
      setErrorMsg('Could not start recording. You can type instead.');
    }
  }, [busy, recorderState.isRecording, snapshot, audioRecorder, stopAndSendRecording]);

  const submitOtpDigits = useCallback(
    async (digits: string) => {
      if (!snapshot || busy) return;
      setBusy(true);
      setErrorMsg(null);
      setOtpError(null);
      try {
        const turn = await mobileApi.sendKeypad(snapshot.sessionId, digits);
        appendTurn(null, turn);
        await syncFromSnapshot(snapshot.sessionId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Verification failed.';
        if (isExpiredCallError(msg)) {
          resetExpiredCall('This call expired on the server. Tap Start call to begin again.');
        } else {
          setOtpError(msg);
          setErrorMsg(msg);
        }
      } finally {
        setBusy(false);
      }
    },
    [appendTurn, busy, resetExpiredCall, snapshot, syncFromSnapshot],
  );

  const tapDemoSms = useCallback(async () => {
    if (!snapshot || busy) return;
    setBusy(true);
    setErrorMsg(null);
    setOtpError(null);
    try {
      const turn = await mobileApi.tapLatestSmsKeypad(snapshot.sessionId);
      appendTurn(null, turn);
      await syncFromSnapshot(snapshot.sessionId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed.';
      if (isExpiredCallError(msg)) {
        resetExpiredCall('This call expired on the server. Tap Start call to begin again.');
      } else {
        setOtpError(msg);
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  }, [appendTurn, busy, resetExpiredCall, snapshot, syncFromSnapshot]);

  const endCall = useCallback(async () => {
    if (!snapshot) return;
    if (recordTimer.current) { clearTimeout(recordTimer.current); recordTimer.current = null; }
    if (recorderState.isRecording) {
      try { await audioRecorder.stop(); } catch { /* discarded on end */ }
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const sid = snapshot.sessionId;
    setSnapshot(null);
    setBubbles([]);
    setInput('');
    setErrorMsg(null);
    setOtpError(null);
    setOtpAttemptsLeft(null);
    try {
      await mobileApi.endCall(sid);
    } catch {
      // Session may already be expired
    } finally {
      await storeCallToken(undefined);
    }
  }, [snapshot]);

  const handleLangChange = useCallback(
    async (next: Lang) => {
      setLang(next);
      if (snapshot) {
        try {
          const updated = await mobileApi.setLanguage(snapshot.sessionId, next);
          setSnapshot(updated);
        } catch {
          // Non-fatal
        }
      }
    },
    [snapshot],
  );

  const handleSimpleChange = useCallback(
    async (enabled: boolean) => {
      setSimpleLanguage(enabled);
      if (snapshot) {
        try {
          const updated = await mobileApi.setSimpleLanguage(snapshot.sessionId, enabled);
          setSnapshot(updated);
        } catch {
          // Non-fatal
        }
      }
    },
    [snapshot],
  );

  const handleApiBaseChange = useCallback(
    async (url: string) => {
      try {
        const clean = await setApiBase(url);
        setApiBaseError(null);
        setApiBaseState(clean);
        setTimeout(() => void bootstrap(), 50);
      } catch (err) {
        setApiBaseError(err instanceof Error ? err.message : 'Invalid server URL.');
      }
    },
    [bootstrap],
  );

  const orbPhase: OrbPhase = !snapshot
    ? busy
      ? 'connecting'
      : 'idle'
    : snapshot.pendingStage === 'otp'
      ? 'otp'
      : busy
        ? 'thinking'
        : 'listening';

  const confirmStage =
    snapshot?.pendingStage === 'confirm1' || snapshot?.pendingStage === 'confirm2'
      ? snapshot.pendingStage
      : null;

  const bodySize = largeText ? 17 : 15;
  const lineH = largeText ? 25 : 22;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />

      {/* Calm Top Header */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={[styles.dot, snapshot ? styles.dotLive : null]} />
          <View>
            <Text style={styles.brandTitle}>AUreka</Text>
            <Text style={styles.brandSub}>
              {snapshot
                ? snapshot.pendingStage === 'otp'
                  ? 'Waiting for keypad code'
                  : `Connected · •••• ${snapshot.mobile.slice(-4)}`
                : chunkCount
                  ? `Voice banking · ${chunkCount} AU docs`
                  : 'AU Bank voice banking'}
            </Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          {snapshot ? (
            <Pressable
              onPress={() => void endCall()}
              accessibilityRole="button"
              accessibilityLabel="End call"
              style={({ pressed }) => [styles.endBtn, pressed && { opacity: 0.85 }]}
            >
              <PhoneOff size={15} color={colors.danger} />
              <Text style={styles.endText}>End</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setMenuOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open settings and cards"
            style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: colors.surfaceMuted }]}
          >
            <MoreVertical size={20} color={colors.ink} />
          </Pressable>
        </View>
      </View>

      {errorMsg ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <Pressable onPress={() => setErrorMsg(null)}>
            <Text style={styles.dismissText}>Dismiss</Text>
          </Pressable>
        </View>
      ) : null}

      {!snapshot ? (
        /* HOME SCREEN — one calm hero orb + Start Call + 4 quick help cards */
        <ScrollView contentContainerStyle={styles.homeContainer} showsVerticalScrollIndicator={false}>
          <View style={styles.hero}>
            <VoiceOrb
              phase={orbPhase}
              size={132}
              onPress={() => void startCall()}
              accessibilityLabel="Start AUreka voice call"
            />
            <Text style={[styles.heroTitle, largeText && { fontSize: 30 }]}>
              {busy ? 'Connecting…' : 'How can we help?'}
            </Text>
            <Text style={[styles.heroSub, { fontSize: bodySize }]}>
              Ask about AU accounts, cards, FD &amp; RD rates, or block a card safely.
            </Text>

            <Pressable
              disabled={busy}
              onPress={() => void startCall()}
              style={({ pressed }) => [
                styles.startBtn,
                busy && { opacity: 0.65 },
                pressed && { backgroundColor: colors.brandPressed },
              ]}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.startText}>Start call</Text>
              )}
            </Pressable>
          </View>

          <View style={styles.quickSection}>
            <Text style={styles.quickHeading}>Quick help</Text>
            <View style={styles.quickGrid}>
              {QUICK_PROMPTS.map(({ label, text, Icon }) => (
                <Pressable
                  key={label}
                  disabled={busy}
                  onPress={() => void startCall(text)}
                  style={({ pressed }) => [styles.quickCard, pressed && { backgroundColor: colors.brandSoft }]}
                >
                  <View style={styles.quickIcon}>
                    <Icon size={18} color={colors.brand} strokeWidth={2} />
                  </View>
                  <Text style={styles.quickLabel}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.trustNote}>
            <ShieldCheck size={14} color={colors.ok} />
            <Text style={styles.trustText}>
              OTP &amp; PIN stay isolated on a secure keypad — never shown to the AI.
            </Text>
          </View>
        </ScrollView>
      ) : (
        /* ACTIVE CALL SCREEN — single calm conversation stream + sticky thumb composer */
        <KeyboardAvoidingView
          style={styles.callWrap}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.chatContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {bubbles.map((b) => {
              const isUser = b.role === 'caller';
              return (
                <View key={b.id} style={[styles.bubbleWrap, isUser ? styles.alignEnd : styles.alignStart]}>
                  <View style={[styles.bubble, isUser ? styles.userBubble : styles.botBubble]}>
                    <Text
                      style={[
                        styles.bubbleText,
                        { fontSize: bodySize, lineHeight: lineH },
                        isUser ? styles.userText : styles.botText,
                      ]}
                    >
                      {b.text}
                    </Text>
                  </View>
                  {!isUser && b.outcome ? (
                    <Pressable
                      onPress={() => setReceipt(b.outcome!)}
                      style={styles.verifiedChip}
                      accessibilityRole="button"
                      accessibilityLabel="View policy receipt"
                    >
                      <ShieldCheck
                        size={12}
                        color={b.outcome.decision === 'DENY' ? colors.danger : colors.ok}
                      />
                      <Text
                        style={[
                          styles.verifiedText,
                          { color: b.outcome.decision === 'DENY' ? colors.danger : colors.ok },
                        ]}
                      >
                        {b.outcome.ruleId === 'OFF_TOPIC_REDIRECT'
                          ? 'Banking scope'
                          : b.outcome.decision === 'ALLOW'
                            ? 'Verified'
                            : b.outcome.decision === 'TRANSFER'
                              ? 'Handoff ready'
                              : 'Policy check'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}

            {busy ? (
              <View style={[styles.bubbleWrap, styles.alignStart]}>
                <View style={[styles.bubble, styles.botBubble, styles.thinkingBubble]}>
                  <ActivityIndicator size="small" color={colors.brand} />
                  <Text style={styles.thinkingText}>Checking with gateway…</Text>
                </View>
              </View>
            ) : null}
          </ScrollView>

          <SafeAreaView edges={['bottom']} style={styles.composerSafe}>
            <View style={styles.composer}>
              <Pressable
                disabled={busy || snapshot.pendingStage === 'otp'}
                onPress={() => void toggleMic()}
                accessibilityRole="button"
                accessibilityLabel={recorderState.isRecording ? 'Stop and send recording' : 'Record voice message'}
                style={({ pressed }) => [
                  styles.micBtn,
                  (busy || snapshot.pendingStage === 'otp') && { opacity: 0.4 },
                  recorderState.isRecording && styles.micBtnRecording,
                  pressed && { backgroundColor: colors.brandPressed },
                ]}
              >
                {recorderState.isRecording
                  ? <Square size={18} color="#FFFFFF" strokeWidth={2.5} />
                  : <Mic size={20} color={colors.ink} strokeWidth={2.2} />}
              </Pressable>
              <TextInput
                value={input}
                onChangeText={setInput}
                onSubmitEditing={() => void sendUtterance(input)}
                editable={!busy && snapshot.pendingStage !== 'otp' && !recorderState.isRecording}
                placeholder={recorderState.isRecording
                  ? 'Listening… tap mic again to send'
                  : lang === 'hi' ? 'Hindi, Hinglish ya English mein likhein…' : 'Ask or type a request…'}
                placeholderTextColor={colors.muted}
                returnKeyType="send"
                style={[styles.composerInput, { fontSize: bodySize }]}
              />
              <Pressable
                disabled={busy || !input.trim() || snapshot.pendingStage === 'otp'}
                onPress={() => void sendUtterance(input)}
                accessibilityRole="button"
                accessibilityLabel="Send message"
                style={({ pressed }) => [
                  styles.sendBtn,
                  (busy || !input.trim() || snapshot.pendingStage === 'otp') && { opacity: 0.4 },
                  pressed && { backgroundColor: colors.brandPressed },
                ]}
              >
                <ArrowUp size={20} color="#FFFFFF" strokeWidth={2.5} />
              </Pressable>
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      )}

      {/* Rule 4 Secure OTP Sheet */}
      <OtpKeypadSheet
        visible={snapshot?.pendingStage === 'otp'}
        mobileTail={(snapshot?.mobile ?? selectedLine).slice(-4)}
        purposeLabel={snapshot?.pendingPurposeLabel ?? null}
        busy={busy}
        errorText={otpError}
        attemptsLeft={otpAttemptsLeft}
        onSubmitDigits={(digits) => void submitOtpDigits(digits)}
        onTapDemoSms={() => void tapDemoSms()}
        onCancel={() => void sendUtterance('no')}
      />

      {/* Destructive / Two-Step Action Confirm Sheet */}
      <ConfirmActionSheet
        stage={confirmStage}
        preview={snapshot?.pendingPreview}
        busy={busy}
        onConfirm={() => void sendUtterance('yes')}
        onCancel={() => void sendUtterance('no')}
      />

      {/* Policy & Citation Receipt Sheet */}
      <ReceiptSheet outcome={receipt} onDismiss={() => setReceipt(null)} />

      {/* Settings & Cards Sheet */}
      <MenuSheet
        visible={menuOpen}
        onDismiss={() => setMenuOpen(false)}
        lang={lang}
        onLangChange={(next) => void handleLangChange(next)}
        largeText={largeText}
        onLargeTextChange={setLargeText}
        simpleLanguage={simpleLanguage}
        onSimpleLanguageChange={(v) => void handleSimpleChange(v)}
        apiBase={apiBase}
        apiBaseError={apiBaseError}
        onApiBaseChange={(url) => void handleApiBaseChange(url)}
        customers={customers}
        selectedLine={selectedLine}
        onSelectLine={setSelectedLine}
        inCall={Boolean(snapshot)}
        cards={snapshot?.cards ?? activeCustomer?.cards ?? []}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AUrekaMobileApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
    backgroundColor: colors.bg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.brand,
  },
  dotLive: {
    backgroundColor: colors.ok,
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
  },
  brandSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  endBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerSoft,
  },
  endText: {
    color: colors.danger,
    fontWeight: '700',
    fontSize: 13.5,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: colors.danger,
    fontWeight: '500',
  },
  dismissText: {
    fontSize: 13,
    color: colors.danger,
    fontWeight: '700',
  },
  homeContainer: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    justifyContent: 'space-between',
  },
  hero: {
    alignItems: 'center',
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  heroTitle: {
    fontSize: 27,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.5,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  heroSub: {
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.xs,
    maxWidth: 300,
    lineHeight: 22,
  },
  startBtn: {
    marginTop: spacing.lg,
    width: '100%',
    maxWidth: 260,
    height: 54,
    borderRadius: radius.pill,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#611829',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  startText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  quickSection: {
    gap: 12,
    marginTop: spacing.md,
  },
  quickHeading: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.muted,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  quickCard: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 15,
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  quickIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
  },
  trustNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.sm,
  },
  trustText: {
    fontSize: 12.5,
    color: colors.muted,
    textAlign: 'center',
    flexShrink: 1,
  },
  callWrap: {
    flex: 1,
  },
  chatContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    gap: 12,
  },
  bubbleWrap: {
    maxWidth: '84%',
    gap: 4,
  },
  alignEnd: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  alignStart: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  bubble: {
    borderRadius: radius.lg,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  userBubble: {
    backgroundColor: colors.brand,
    borderBottomRightRadius: 6,
  },
  botBubble: {
    backgroundColor: colors.surface,
    borderBottomLeftRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
  },
  thinkingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  thinkingText: {
    fontSize: 13.5,
    color: colors.muted,
  },
  bubbleText: {
    fontWeight: '400',
  },
  userText: {
    color: '#FFFFFF',
  },
  botText: {
    color: colors.ink,
  },
  verifiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  verifiedText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  composerSafe: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: colors.ink,
  },
  micBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnRecording: {
    backgroundColor: colors.brand,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
