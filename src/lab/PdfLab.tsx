import { useEffect, useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { buildPacket, type PacketResult } from '../pdf/packet';
import { pdfPlatform } from '../pdf/platform';
import { PacketFileError, type FileProblem, type InputFile } from '../pdf/types';
import { formatBytes, MB } from '../ui/bytes';
import { useTheme, useWide, type Theme } from '../ui/theme';
import {
  browserName, canSharePdf, copyText, downloadPdf, imageUrl, onFilesDropped, pickFiles, releaseUrl, sharePdf,
} from './files';
import { makeSamples } from './samples';

const PROBLEMS: Record<FileProblem, string> = {
  locked: 'needs a password. Save a copy without the password, then add that copy.',
  damaged: 'could not be read. It may be damaged. Try saving or downloading it again.',
  unsupported: 'is not a file we can use here. Add a PDF, JPG or PNG.',
  empty: 'is empty. Try downloading it again.',
};
const OUTPUT_NAME = 'Hirefold-test-packet.pdf';

interface Outcome {
  result: PacketResult;
  seconds: number;
  previews: string[];
}

export function PdfLab() {
  const theme = useTheme();
  const wide = useWide();
  const [files, setFiles] = useState<InputFile[]>([]);
  const [limit, setLimit] = useState('2');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [zoomed, setZoomed] = useState<number | null>(null);
  const [shareable, setShareable] = useState(false);

  useEffect(() => setShareable(canSharePdf()), []);
  useEffect(() => () => outcome?.previews.forEach(releaseUrl), [outcome]);

  const add = (more: InputFile[]) => {
    if (more.length === 0) return;
    setFiles((now) => [...now, ...more]);
    setOutcome(null);
    setMessage(null);
  };
  useEffect(() => onFilesDropped(add), []);

  const attempt = async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try {
      await work();
    } catch (error) {
      setMessage(
        error instanceof PacketFileError
          ? `${error.fileName} ${PROBLEMS[error.problem]}`
          : 'This did not finish. Your device may be low on memory. Close other tabs or use fewer files, then try again.',
      );
    } finally {
      setBusy(null);
    }
  };

  const limitMb = Number(limit.replace(',', '.'));
  const limitValid = Number.isFinite(limitMb) && limitMb > 0;

  const build = () =>
    attempt('Reading files', async () => {
      setOutcome(null);
      setZoomed(null);
      const start = performance.now();
      const result = await buildPacket(files, limitMb * MB, pdfPlatform, ({ stage, done, total }) =>
        setBusy(stage === 'reading' ? `Reading file ${done + 1} of ${total}` : `Making pages smaller, step ${done + 1} of up to ${total}`),
      );
      const seconds = (performance.now() - start) / 1000;
      setBusy('Preparing the preview');
      const pdf = await pdfPlatform.openPdf(result.bytes);
      const previews: string[] = [];
      try {
        for (let i = 0; i < pdf.pageCount; i++) previews.push(imageUrl((await pdf.render(i, 130, 0.85)).bytes));
      } finally {
        await pdf.close();
      }
      setOutcome({ result, seconds, previews });
    });

  // Sizes and timings only: no file names and nothing from inside the files.
  const report = outcome && [
    `Hirefold PDF test, ${files.length} files, ${outcome.result.pages.length} pages`,
    `Added ${formatBytes(outcome.result.inputBytes)}, merged ${formatBytes(outcome.result.mergedBytes)}, final ${formatBytes(outcome.result.bytes.length)}`,
    `Limit ${formatBytes(outcome.result.limitBytes)}: ${outcome.result.fits ? 'fits' : 'does not fit'}, ${outcome.result.dpi ?? 'original'} dpi, ${outcome.seconds.toFixed(1)} s`,
    ...outcome.result.pages.map((p, i) => `Page ${i + 1} ${p.kind}: ${formatBytes(p.before)} to ${formatBytes(p.after)}`),
    browserName(),
  ].join('\n');

  const text = { color: theme.text };
  const muted = { color: theme.muted };

  return (
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.screen}>
      <Text style={[styles.brand, { color: theme.accent }]}>Hirefold</Text>
      <Text role="heading" aria-level={1} style={[styles.title, text]}>PDF test</Text>
      <Text style={[styles.body, muted]}>
        Merge files into one PDF and see how small it can get while staying readable. Everything happens on this device.
        Use sample files only, not real IDs.
      </Text>

      <View style={[styles.columns, wide && styles.columnsWide]}>
        <View style={wide && styles.left}>
          <Card theme={theme} title="1. Files">
            {files.length === 0 && (
              <Text style={[styles.body, muted]}>
                {wide ? 'Drop files anywhere on this page, or choose them below.' : 'Add PDF, JPG or PNG files.'}
              </Text>
            )}
            {files.map((file, i) => (
              <View key={i} style={[styles.row, { borderColor: theme.line }]}>
                <Text style={[styles.body, styles.grow, text]} numberOfLines={2}>{i + 1}. {file.name}</Text>
                <Text style={[styles.body, muted]}>{formatBytes(file.bytes.length)}</Text>
              </View>
            ))}
            <View style={styles.buttons}>
              <Button theme={theme} label="Choose files" disabled={!!busy} onPress={() => void pickFiles().then(add, () => setMessage('Those files could not be opened. Try again.'))} />
              <Button theme={theme} label="Use 5 sample files" disabled={!!busy} onPress={() => void attempt('Making sample files', async () => { setFiles([]); add(await makeSamples()); })} />
              {files.length > 0 && <Button theme={theme} label="Clear" disabled={!!busy} onPress={() => { setFiles([]); setOutcome(null); setMessage(null); }} />}
            </View>
          </Card>

          <Card theme={theme} title="2. Size limit">
            <View style={styles.limit}>
              <TextInput
                aria-label="Size limit in MB"
                inputMode="decimal"
                value={limit}
                onChangeText={setLimit}
                style={[styles.input, { color: theme.text, borderColor: limitValid ? theme.line : theme.warn, backgroundColor: theme.background }]}
              />
              <Text style={[styles.body, text]}>MB</Text>
            </View>
            {!limitValid && <Text style={[styles.body, { color: theme.warn }]}>Type a number above 0, such as 2.</Text>}
            <Button theme={theme} primary label={busy ? 'Working…' : 'Make one PDF'} disabled={!!busy || !limitValid || files.length === 0} onPress={() => void build()} />
          </Card>

          <View aria-live="polite">
            {busy && <Text style={[styles.body, styles.notice, text]}>{busy}…</Text>}
            {message && <Notice theme={theme}>{message}</Notice>}
          </View>
        </View>

        {outcome && (
          <View style={wide && styles.right}>
            <Card theme={theme} title="3. Result">
              <Text testID="final-size" style={[styles.size, text]}>{formatBytes(outcome.result.bytes.length)}</Text>
              <Text style={[styles.body, muted]}>
                {formatBytes(outcome.result.inputBytes)} added, {formatBytes(outcome.result.mergedBytes)} after merging. {outcome.seconds.toFixed(1)} seconds.
              </Text>
              {outcome.result.fits ? (
                <Text style={[styles.body, styles.strong, { color: theme.accent }]}>
                  ✓ Fits your {formatBytes(outcome.result.limitBytes)} limit
                  {outcome.result.dpi ? `. Scans and photos were reduced to ${outcome.result.dpi} dpi.` : ' at original quality.'}
                </Text>
              ) : (
                <Notice theme={theme}>
                  {`Over your ${formatBytes(outcome.result.limitBytes)} limit. This is the smallest we can make it while keeping it readable. Remove a page, send it in two parts, or ask if a bigger file is OK.`}
                </Notice>
              )}
              <View style={styles.buttons}>
                <Button theme={theme} primary label="Download" onPress={() => downloadPdf(outcome.result.bytes, OUTPUT_NAME)} />
                {shareable && <Button theme={theme} label="Share" onPress={() => void sharePdf(outcome.result.bytes, OUTPUT_NAME).catch(() => setMessage('Sharing did not work here. Use Download instead.'))} />}
                <Button theme={theme} label="Copy test report" onPress={() => void copyText(report!).then(() => setMessage('Report copied. It has sizes and timings only.'), () => setMessage('Could not copy. Select the text of the page list instead.'))} />
              </View>
            </Card>

            <Card theme={theme} title="Check the pages">
              <Text style={[styles.body, muted]}>Tap a page to see it large and check that small text is readable.</Text>
              <View style={styles.pages}>
                {outcome.previews.map((uri, i) => {
                  const page = outcome.result.pages[i]!;
                  const large = zoomed === i;
                  return (
                    <Pressable
                      key={uri}
                      role="button"
                      aria-label={`Page ${i + 1}, ${large ? 'make smaller' : 'make larger'}`}
                      onPress={() => setZoomed(large ? null : i)}
                      style={large ? styles.pageLarge : styles.page}
                    >
                      <Image source={{ uri }} resizeMode="contain" style={[styles.preview, { borderColor: theme.line }]} />
                      <Text style={[styles.caption, text]}>Page {i + 1}, {page.kind}</Text>
                      <Text style={[styles.caption, muted]}>
                        {page.recompressed ? `${formatBytes(page.before)} to ${formatBytes(page.after)}` : 'Original quality'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Card>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function Card({ theme, title, children }: { theme: Theme; title: string; children: ReactNode }) {
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.line }]}>
      <Text role="heading" aria-level={2} style={[styles.heading, { color: theme.text }]}>{title}</Text>
      {children}
    </View>
  );
}

function Notice({ theme, children }: { theme: Theme; children: string }) {
  return (
    <View style={[styles.notice, { backgroundColor: theme.warnSurface }]}>
      <Text style={[styles.body, { color: theme.warn }]}>{children}</Text>
    </View>
  );
}

function Button({ theme, label, onPress, primary, disabled }: {
  theme: Theme; label: string; onPress: () => void; primary?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable
      role="button"
      disabled={disabled}
      aria-disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { borderColor: theme.accent, backgroundColor: primary ? theme.accent : 'transparent', opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
      ]}
    >
      <Text style={[styles.buttonText, { color: primary ? theme.onAccent : theme.accent }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { width: '100%', maxWidth: 1240, marginHorizontal: 'auto', padding: 16, paddingVertical: 32 },
  brand: { fontSize: 18, fontWeight: '700' },
  title: { fontSize: 32, fontWeight: '700', marginTop: 4, marginBottom: 8 },
  body: { fontSize: 16, lineHeight: 24 },
  strong: { fontWeight: '600' },
  columns: { marginTop: 20 },
  columnsWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  left: { width: 400 },
  right: { flex: 1 },
  card: { borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 16, gap: 12 },
  heading: { fontSize: 18, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12, paddingBottom: 8, borderBottomWidth: 1 },
  grow: { flex: 1, minWidth: 0 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  button: { minHeight: 48, paddingHorizontal: 18, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  limit: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { width: 96, height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 18 },
  size: { fontSize: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
  notice: { borderRadius: 10, padding: 12, marginBottom: 8 },
  pages: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  page: { width: 132 },
  pageLarge: { width: '100%' },
  preview: { width: '100%', aspectRatio: 0.707, borderWidth: 1, backgroundColor: '#FFFFFF' },
  caption: { fontSize: 14, lineHeight: 20, marginTop: 2 },
});
