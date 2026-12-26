import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {act, create, ReactTestRenderer} from 'react-test-renderer';
import {AppButton, BackHeader} from '../src/components/ui';
import {LectureScreen} from '../src/screens/LectureScreen';
import {AppProvider, useApp} from '../src/store/AppProvider';

test.each(['clear', 'undo', 'replace'])(
  'saving the board after %s keeps only the active annotations and memo',
  async action => {
    await AsyncStorage.clear();
    await AsyncStorage.setItem('@kangku/session/v1', 'user-demo');
    let app!: ReturnType<typeof useApp>;
    let renderer!: ReactTestRenderer;

    function TestLecture() {
      app = useApp();
      return app.db.notes.length ? (
        <LectureScreen
          lectureId={app.db.lectures[0].id}
          onBack={jest.fn()}
          onContinueStudy={jest.fn()}
        />
      ) : null;
    }

    await act(async () => {
      renderer = create(
        <AppProvider>
          <TestLecture />
        </AppProvider>,
      );
    });
    const {id, activeMaterialVersionId: version} = app.db.lectures[0];
    const stroke = {
      id: 'stroke-a',
      authorId: app.currentUser?.id,
      color: '#FF0000',
      size: 6,
      points: [{x: 0.25, y: 0.75}],
    };
    await act(async () => {
      await app.publishStroke(id, version, stroke);
      await app.saveNote(id, version, [stroke], 'original memo');
    });

    await act(async () => {
      if (action === 'clear') {
        await app.clearMyStrokes(id, version);
      } else if (action === 'undo') {
        await app.deleteStroke(id, version, stroke.id);
      } else {
        await app.replaceLectureMaterial(id, {
          name: 'new.pdf',
          uri: 'demo://new.pdf',
          mimeType: 'application/pdf',
        });
      }
    });

    await act(async () => {
      const start = renderer.root.find(
        node => node.type === AppButton && !node.props.variant,
      );
      start.props.onPress();
    });
    await act(async () => {
      renderer.root.findByType(BackHeader).props.onBack();
    });

    expect(app.db.notes[0]).toMatchObject({
      materialVersionId: app.db.lectures[0].activeMaterialVersionId,
      strokes: [],
      memo: action === 'replace' ? '' : 'original memo',
    });
    if (action === 'replace') {
      expect(app.db.notes[1]).toMatchObject({
        materialVersionId: version,
        strokes: [stroke],
        memo: 'original memo',
      });
    }
    act(() => renderer.unmount());
  },
  15000,
);
