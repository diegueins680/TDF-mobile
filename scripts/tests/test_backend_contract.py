import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import unittest.mock

spec = importlib.util.spec_from_file_location('contract', Path(__file__).parents[1] / 'check-backend-contract.py')
contract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(contract)

TYPES = '''export interface paths {
    "/events": {
        get: operations["listEvents"];
    };
    "/events/{eventId}/tickets": {
        get: operations["listTickets"];
    };
    "/social-events/tickets": {
        get: operations["listHeldTickets"];
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        "/not-a-path": {
        };
    };
}
'''
CONTRACT = '''openapi: 3.0.0
paths:
  /events:
    get:
      operationId: listEvents
  # A comment between paths.
  /events/{eventId}/tickets: { $ref: './events.yaml#/paths/tickets' }
  "/quoted/{id}":
    $ref: './other.yaml#/paths/quoted'
security:
  /not-a-path:
    - bearer: []
'''


class BackendContractTests(unittest.TestCase):
    def test_reads_only_declared_paths_from_types_and_contract(self):
        self.assertEqual(contract.typed_paths(TYPES),
                         {'/events', '/events/{eventId}/tickets', '/social-events/tickets'})
        self.assertEqual(contract.contract_paths(CONTRACT),
                         {'/events', '/events/{eventId}/tickets', '/quoted/{id}'})

    def test_unreadable_inputs_are_errors_not_an_empty_comparison(self):
        for call, source in [(contract.typed_paths, 'export const nothing = 1;'),
                             (contract.contract_paths, 'openapi: 3.0.0\n'),
                             (contract.contract_paths, 'paths:\ncomponents: {}\n')]:
            with self.subTest(source=source), self.assertRaises(ValueError):
                call(source)
        for allowed in ['{}', '{"aheadOfBackend": {"/a": ""}}', '{"aheadOfBackend": {"a": "reason"}}']:
            with self.subTest(allowed=allowed), self.assertRaises(ValueError):
                contract.allowed_paths(allowed)

    def test_a_path_ahead_of_the_backend_must_be_listed(self):
        typed, backend = contract.typed_paths(TYPES), contract.contract_paths(CONTRACT)
        report = contract.compare(typed, backend, {}, {})
        self.assertEqual(report['unlisted'], ['/social-events/tickets'])
        listed = contract.compare(typed, backend, {'/social-events/tickets': 'tdf-app #912'}, {})
        self.assertEqual(listed['unlisted'], [])
        self.assertEqual(listed['staleAllowances'], [])
        stale = contract.compare(typed, backend, {'/events': 'merged since'}, {})
        self.assertEqual(stale['staleAllowances'], ['/events'])

    def test_mentions_match_whole_paths_with_any_parameter_spelling(self):
        sources = {
            'src/api/events.ts': "get('/social-events/tickets');\nget(`/events/${eventId}/tickets?limit=5`);",
            'src/api/orders.ts': "get('/social-events/ticket-orders');\nget('/events/' + id);",
        }
        self.assertEqual(contract.callers('/social-events/tickets', sources), ['src/api/events.ts'])
        self.assertEqual(contract.callers('/events/{eventId}/tickets', sources), ['src/api/events.ts'])
        self.assertEqual(contract.callers('/events/{eventId}', sources), [])

    def test_committed_allowances_are_well_formed_and_still_typed(self):
        root = Path(__file__).parents[2]
        allowed = contract.allowed_paths((root / 'contracts/ahead-of-backend.json').read_text())
        typed = contract.typed_paths((root / 'src/api/generated/types.ts').read_text())
        self.assertLessEqual(set(allowed), typed)

    def test_missing_allowance_fails_the_command(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'api.yaml'
            file.write_text('paths:\n  /only-this:\n    get: {}\n')
            with unittest.mock.patch('builtins.print'):
                self.assertEqual(contract.main(['--contract', str(file)]), 1)


if __name__ == '__main__':
    unittest.main()
