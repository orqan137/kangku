import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {View} from 'react-native';
import {act, create, ReactTestRenderer} from 'react-test-renderer';
import {AppButton, AppText, BackHeader} from '../src/components/ui';
import {LectureScreen} from '../src/screens/LectureScreen';
import {AppProvider, useApp} from '../src/store/AppProvider';

function touch(x: number, y: number, time: number) {
  return {
    nativeEvent: {locationX: x, locationY: y},
    touchHistory: {
      mostRecentTimeStamp: time,
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      touchBank: [
        {
          touchActive: true,
          currentTimeStamp: time,
          currentPageX: x,
          currentPageY: y,
          previousPageX: 25,
          previousPageY: 50,
        },
      ],
    },
  };
}

test.each([
  'interrupt',
  'leave',
  'release',
  'concurrent',
  'same-tick',
  'undo',
  'clear',
  'undo-preview',
])(
  'the persisted board contains only completed strokes after %s',
  async action => {
    await AsyncStorage.clear();
    await AsyncStorage.setItem('@kangku/session/v1', 'user-demo');
    let app!: ReturnType<typeof useApp>;
    let renderer!: ReactTestRenderer;

    function TestLecture() {
      app = useApp();
      return app.ready ? (
        <LectureScreen
          lectureId={app.db.lectures[0].id}
          onBack={jest.fn()}
          onContinueStudy={jest.fn()}
        />
      ) : null;
    }

    const mount = () =>
      act(async () => {
        renderer = create(
          <AppProvider>
            <TestLecture />
          </AppProvider>,
        );
      });
    await mount();
    await act(async () => {
      const start = renderer.root.find(
        node => node.type === AppButton && !node.props.variant,
      );
      start.props.onPress();
    });

    const board = renderer.root.find(
      node =>
        node.type === View &&
        node.props.onLayout &&
        Boolean(node.props.onResponderGrant),
    );
    act(() => {
      board.props.onLayout({
        nativeEvent: {layout: {width: 100, height: 100}},
      });
    });
    act(() => {
      board.props.onResponderGrant(touch(25, 50, 1));
      board.props.onResponderMove(touch(75, 90, 2));
    });
    expect(app.db.annotationOperations).toHaveLength(0);

    const {id, activeMaterialVersionId} = app.db.lectures[0];
    const publishIncoming = () =>
      app.publishStroke(id, activeMaterialVersionId, {
        id: 'incoming',
        points: [{x: 0.1, y: 0.2}],
        color: '#000000',
        size: 4,
      });
    if (action === 'concurrent') {
      await act(publishIncoming);
    }

    await act(async () => {
      const incoming = action === 'same-tick' ? publishIncoming() : undefined;
      if (action === 'release') {
        board.props.onResponderRelease();
        board.props.onResponderRelease();
      } else if (['undo', 'clear', 'undo-preview'].includes(action)) {
        board.props.onResponderRelease();
        if (action === 'undo-preview') {
          board.props.onResponderGrant(touch(50, 80, 3));
        }
        const icon = action === 'clear' ? '🧹' : '↩';
        let button = renderer.root.find(
          node => node.type === AppText && node.props.children === icon,
        );
        while (!button.props.onPress && button.parent) {
          button = button.parent;
        }
        button.props.onPress();
      } else if (action !== 'leave') {
        board.props.onResponderTerminate();
      }
      renderer.root.findByType(BackHeader).props.onBack();
      await incoming;
    });
    act(() => renderer.unmount());
    await mount();
    const operations = app.db.annotationOperations;
    const saved = app.db.notes[0].strokes;
    if (
      action === 'release' ||
      action === 'undo-preview' ||
      action === 'concurrent' ||
      action === 'same-tick'
    ) {
      expect(operations).toHaveLength(1);
      expect(operations[0]).toMatchObject({
        kind: 'stroke.upsert',
        stroke: saved[0],
      });
      expect(saved).toHaveLength(1);
      if (action === 'release' || action === 'undo-preview') {
        expect(saved[0].points).toEqual([
          {x: 0.25, y: 0.5},
          {x: 0.75, y: 0.9},
        ]);
      } else {
        expect(saved[0].id).toBe('incoming');
      }
    } else if (action === 'undo' || action === 'clear') {
      expect(operations.map(operation => operation.kind)).toEqual([
        'stroke.upsert',
        action === 'undo' ? 'stroke.delete' : 'actor.clear',
      ]);
      expect(saved).toEqual([]);
    } else {
      expect(operations).toEqual([]);
      expect(saved).toEqual([]);
    }
    act(() => renderer.unmount());
  },
  15000,
);
