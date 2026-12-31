import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {PDFDocument} from 'pdf-lib/dist/pdf-lib.min.js';
import {StyleSheet, TextInput, View} from 'react-native';
import BlobUtil from 'react-native-blob-util';
import Pdf from 'react-native-pdf';
import {act, create, ReactTestRenderer} from 'react-test-renderer';
import App from '../App';
import {BottomNav} from '../src/components/BottomNav';
import {AppButton, AppText, BackHeader} from '../src/components/ui';
import {LectureScreen} from '../src/screens/LectureScreen';
import {AppProvider, useApp} from '../src/store/AppProvider';
import {Database} from '../src/types';

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: 'SafeAreaProvider',
  SafeAreaView: 'SafeAreaView',
}));

const key = '@kangku/database/v1';
const readFile = jest.mocked(BlobUtil.fs.readFile);
let renderer: ReactTestRenderer;
let db: Database;

beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('@kangku/session/v1', 'user-demo');
  readFile.mockReset();
  let app!: ReturnType<typeof useApp>;
  function Seed() {
    app = useApp();
    return null;
  }
  await act(async () => {
    renderer = create(
      <AppProvider>
        <Seed />
      </AppProvider>,
    );
  });
  const {id} = app.db.lectures[0];
  for (const [version, color] of [
    ['old', '#a00001'],
    ['new', '#b00002'],
  ]) {
    await act(async () => {
      const result = await app.replaceLectureMaterial(id, {
        name: 'slides.pdf',
        uri: `file:///${version}/slides.pdf`,
        mimeType: 'application/pdf',
      });
      if (!result.ok) {
        throw new Error(result.message);
      }
      await app.saveNote(
        id,
        result.data.id,
        [
          {
            id: version,
            pageIndex: 1,
            color,
            size: 7,
            points: [{x: 0.3, y: 0.4}],
          },
        ],
        version,
      );
    });
  }
  act(() => renderer.unmount());
  db = JSON.parse((await AsyncStorage.getItem(key))!);
});

afterEach(() => act(() => renderer.unmount()));

function press(text: string) {
  let button = renderer.root.find(
    node =>
      node.type === AppText &&
      React.Children.toArray(node.props.children).includes(text),
  );
  while (!button.props.onPress && button.parent) {
    button = button.parent;
  }
  button.props.onPress();
}

function dots(color: string) {
  return renderer.root.findAll(
    node =>
      node.type === View &&
      StyleSheet.flatten(node.props.style)?.backgroundColor === color,
  );
}

test('the archive opens the matching PDF and memo without starting or saving the class', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([100, 200]);
  pdf.addPage([100, 200]);
  readFile.mockResolvedValue(await pdf.saveAsBase64({dataUri: false}));
  await act(async () => {
    renderer = create(<App />);
  });
  act(() => renderer.root.findByType(BottomNav).props.onChange('my'));
  const before = await AsyncStorage.getItem(key);
  act(() => press('📝'));
  await act(async () => press(' 🔒'));
  expect(readFile).toHaveBeenCalledTimes(1);
  expect(readFile).toHaveBeenCalledWith('/old/slides.pdf', 'base64');
  const {root} = renderer;
  expect(root.findByType(Pdf).props.source.uri).toBe('file:///old/slides.pdf');
  expect(root.findByType(BackHeader).props.subtitle).toContain('v2');
  expect(root.findAllByType(AppButton)).toHaveLength(0);
  expect(root.findAllByType(TextInput)).toHaveLength(0);
  expect(
    root.findAll(
      node =>
        node.type === View &&
        node.props.onResponderGrant &&
        node.props.onLayout,
    ),
  ).toHaveLength(0);
  expect(root.findByProps({children: 'old'})).toBeDefined();
  const loaded = () =>
    root.findByType(Pdf).props.onLoadComplete(2, '', {width: 100, height: 200});
  act(loaded);
  expect(dots('#a00001')).toHaveLength(0);
  act(() => press('›'));
  expect(root.findByType(Pdf).props.page).toBe(2);
  expect(dots('#a00001')).toHaveLength(0);
  act(loaded);
  expect(dots('#a00001')).toHaveLength(1);
  expect(dots('#b00002')).toHaveLength(0);
  act(() => root.findByType(Pdf).props.onError());
  expect(dots('#a00001')).toHaveLength(0);
  await act(async () => root.findByType(BackHeader).props.onBack());
  expect(root.findByType(BottomNav).props.active).toBe('my');
  expect(await AsyncStorage.getItem(key)).toEqual(before);
});

test('the current version still opens the regular lecture', async () => {
  readFile.mockRejectedValue(new Error('offline'));
  await act(async () => {
    renderer = create(<App />);
  });
  act(() => renderer.root.findByType(BottomNav).props.onChange('my'));
  act(() => press('📝'));
  await act(async () => press(' · v3'));
  expect(
    renderer.root.findByType(LectureScreen).props.archivedVersionId,
  ).toBeUndefined();
  expect(readFile).toHaveBeenCalledWith('/new/slides.pdf', 'base64');
  expect(renderer.root.findAllByType(AppButton).length).toBeGreaterThan(0);
});

test.each(['missing metadata', 'foreign note', 'missing file', 'left room'])(
  'no fallback to another PDF or an editable board on %s',
  async reason => {
    const lecture = db.lectures[0];
    const note = db.notes[1];
    if (reason === 'missing metadata') {
      lecture.materialVersions = lecture.materialVersions.filter(
        m => m.id !== note.materialVersionId,
      );
    } else if (reason === 'foreign note') {
      note.ownerId = 'other';
    } else if (reason === 'left room') {
      db.rooms[0].memberIds = [];
    }
    readFile.mockRejectedValue(new Error('unavailable'));
    await AsyncStorage.setItem(key, JSON.stringify(db));
    await act(async () => {
      renderer = create(
        <AppProvider>
          <LectureScreen
            lectureId={lecture.id}
            archivedVersionId={note.materialVersionId}
            onBack={jest.fn()}
            onContinueStudy={jest.fn()}
          />
        </AppProvider>,
      );
    });
    expect(readFile).toHaveBeenCalledTimes(reason === 'missing file' ? 1 : 0);
    if (reason === 'missing file') {
      expect(readFile).toHaveBeenCalledWith('/old/slides.pdf', 'base64');
    }
    expect(renderer.root.findAllByType(Pdf)).toHaveLength(0);
    expect(renderer.root.findAllByType(AppButton)).toHaveLength(0);
    expect(dots('#a00001')).toHaveLength(0);
  },
);
