import { BackHandler } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { LeaveUnavailableDestination } from '../src/components/LeaveUnavailableDestination';

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = false;

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => mockCanGoBack }),
}));

describe('LeaveUnavailableDestination', () => {
  beforeEach(() => {
    mockBack.mockReset();
    mockReplace.mockReset();
  });

  it('returns to the previous screen when there is one', () => {
    mockCanGoBack = true;
    render(<LeaveUnavailableDestination locale="es" />);
    fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    expect(mockBack).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('goes to the start screen instead of leaving the person stuck', () => {
    mockCanGoBack = false;
    render(<LeaveUnavailableDestination locale="en" />);
    fireEvent.press(screen.getByRole('button', { name: 'Go back' }));
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/directory');
  });

  it('keeps Android Back inside the app', () => {
    mockCanGoBack = false;
    const listeners: Array<() => boolean> = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      listeners.push(handler as () => boolean);
      return { remove: jest.fn() };
    });
    render(<LeaveUnavailableDestination />);
    expect(listeners.at(-1)?.()).toBe(true);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/directory');
  });
});
