import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { BottomSheet } from './BottomSheet';
import { DEFAULT_API_BASE, LOCAL_EMULATOR_API_BASE } from '../api';
import { colors, radius, spacing } from '../theme';
import type { CustomerSummary, Lang } from '../types';

interface Props {
  visible: boolean;
  onDismiss: () => void;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  largeText: boolean;
  onLargeTextChange: (v: boolean) => void;
  simpleLanguage: boolean;
  onSimpleLanguageChange: (v: boolean) => void;
  apiBase: string;
  apiBaseError?: string | null;
  onApiBaseChange: (url: string) => void;
  customers: CustomerSummary[];
  selectedLine: string;
  onSelectLine: (mobile: string) => void;
  inCall: boolean;
  cards: { id: string; kind: string; last4: string; status: string; ecom: boolean; pos: boolean; atm: boolean }[];
}

export function MenuSheet({
  visible,
  onDismiss,
  lang,
  onLangChange,
  largeText,
  onLargeTextChange,
  simpleLanguage,
  onSimpleLanguageChange,
  apiBase,
  apiBaseError,
  onApiBaseChange,
  customers,
  selectedLine,
  onSelectLine,
  inCall,
  cards,
}: Props) {
  const [urlDraft, setUrlDraft] = useState(apiBase);
  const [prevVisible, setPrevVisible] = useState(visible);
  const [prevApiBase, setPrevApiBase] = useState(apiBase);
  if (visible !== prevVisible || apiBase !== prevApiBase) {
    setPrevVisible(visible);
    setPrevApiBase(apiBase);
    setUrlDraft(apiBase);
  }

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Settings &amp; cards</Text>

        <View style={styles.section}>
          <Text style={styles.label}>Language</Text>
          <View style={styles.segRow}>
            {(['en', 'hi'] as const).map((code) => (
              <Pressable
                key={code}
                onPress={() => onLangChange(code)}
                style={[styles.segBtn, lang === code && styles.segActive]}
              >
                <Text style={[styles.segText, lang === code && styles.segTextActive]}>
                  {code === 'en' ? 'English' : 'हिंदी / Hinglish'}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Large text</Text>
            <Switch
              value={largeText}
              onValueChange={onLargeTextChange}
              trackColor={{ false: colors.hairline, true: colors.brand }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Slower, simpler replies</Text>
            <Switch
              value={simpleLanguage}
              onValueChange={onSimpleLanguageChange}
              trackColor={{ false: colors.hairline, true: colors.brand }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {cards.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.label}>Your cards (simulated)</Text>
            {cards.map((c) => (
              <View style={styles.cardRow} key={c.id}>
                <View>
                  <Text style={styles.cardTitle}>
                    {c.kind === 'credit' ? 'Credit' : 'Debit'} •••• {c.last4}
                  </Text>
                  <Text style={styles.cardMeta}>
                    ATM {c.atm ? 'on' : 'off'} · POS {c.pos ? 'on' : 'off'} · Online {c.ecom ? 'on' : 'off'}
                  </Text>
                </View>
                <View style={[styles.statusPill, c.status === 'ACTIVE' ? styles.okPill : styles.warnPill]}>
                  <Text style={[styles.statusText, { color: c.status === 'ACTIVE' ? colors.ok : colors.warn }]}>
                    {c.status === 'ACTIVE' ? 'Active' : c.status.replace('_', ' ')}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {!inCall && customers.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.label}>Demo caller</Text>
            <View style={styles.chipWrap}>
              {customers.slice(0, 4).map((c) => {
                const active = c.mobile === selectedLine;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => onSelectLine(c.mobile)}
                    style={[styles.chip, active && styles.segActive]}
                  >
                    <Text style={[styles.chipText, active && styles.segTextActive]}>
                      {c.id} · •••• {c.mobile.slice(-4)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.label}>Server endpoint</Text>
          <View style={styles.segRow}>
            <Pressable
              onPress={() => {
                setUrlDraft(DEFAULT_API_BASE);
                onApiBaseChange(DEFAULT_API_BASE);
              }}
              style={[styles.segBtn, apiBase === DEFAULT_API_BASE && styles.segActive]}
            >
              <Text style={[styles.segText, apiBase === DEFAULT_API_BASE && styles.segTextActive]}>
                Production
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setUrlDraft(LOCAL_EMULATOR_API_BASE);
                onApiBaseChange(LOCAL_EMULATOR_API_BASE);
              }}
              style={[styles.segBtn, apiBase === LOCAL_EMULATOR_API_BASE && styles.segActive]}
            >
              <Text style={[styles.segText, apiBase === LOCAL_EMULATOR_API_BASE && styles.segTextActive]}>
                Local (10.0.2.2)
              </Text>
            </Pressable>
          </View>
          <TextInput
            value={urlDraft}
            onChangeText={setUrlDraft}
            onEndEditing={() => onApiBaseChange(urlDraft)}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://..."
            style={styles.input}
          />
          {apiBaseError ? <Text style={styles.urlError}>{apiBaseError}</Text> : null}
        </View>

        <Text style={styles.footnote}>
          Simulated voice banking demo. Never speak an OTP, PIN, or CVV aloud.
        </Text>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.ink,
  },
  section: {
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.muted,
  },
  segRow: {
    flexDirection: 'row',
    gap: 8,
  },
  segBtn: {
    flex: 1,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segActive: {
    backgroundColor: colors.brand,
  },
  segText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.ink,
  },
  segTextActive: {
    color: '#FFFFFF',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  toggleLabel: {
    fontSize: 15,
    color: colors.ink,
    fontWeight: '500',
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg,
    padding: 12,
    borderRadius: radius.md,
  },
  cardTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  cardMeta: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  okPill: {
    backgroundColor: colors.okSoft,
  },
  warnPill: {
    backgroundColor: colors.warnSoft,
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  input: {
    height: 40,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingHorizontal: 12,
    fontSize: 13,
    color: colors.ink,
    backgroundColor: colors.bg,
  },
  footnote: {
    fontSize: 12,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  urlError: {
    fontSize: 12,
    color: colors.danger,
    fontWeight: '500',
  },
});
