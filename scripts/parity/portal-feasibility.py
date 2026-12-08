"""P0 interactive GNOME/Wayland lab; never run against production automation.

Without --expect this only checks readiness. --expect grant/deny explicitly opens
the OS permission dialog. A granted pointer receives one zero-motion request;
no keys, clicks, capture streams, persistence or restore tokens are requested.
"""
import argparse
import json
import os
import platform
import sys
import uuid


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--expect', choices=['grant', 'deny'])
    args = parser.parse_args()
    environment = 'wsl' if 'microsoft' in platform.release().lower() else 'native-linux' if platform.system() == 'Linux' else 'unqualified-platform'
    report = {'schema': 'inferint.parity-portal-feasibility/1', 'passed': False,
              'environment': environment, 'status': 'blocked',
              'scope': 'RemoteDesktop pointer/keyboard permission and revocation mechanism only'}
    if platform.system() != 'Linux' or 'microsoft' in platform.release().lower():
        report['reason'] = 'Requires a native Linux desktop; WSL is not reference-host evidence'
        return report, 2
    if os.getuid() == 0:
        report['reason'] = 'Use an unprivileged disposable desktop QA user'
        return report, 2
    if os.environ.get('XDG_SESSION_TYPE') != 'wayland' or 'gnome' not in os.environ.get('XDG_CURRENT_DESKTOP', '').lower():
        report['reason'] = 'Run in the selected GNOME/Wayland QA session'
        return report, 2
    try:
        from gi.repository import Gio, GLib
    except ImportError:
        report['reason'] = 'Install the QA-host Python GObject/GIO prerequisite'
        return report, 2
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    service, base, interface = 'org.freedesktop.portal.Desktop', '/org/freedesktop/portal/desktop', 'org.freedesktop.portal.RemoteDesktop'
    owner = bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'NameHasOwner', GLib.Variant('(s)', (service,)), None, Gio.DBusCallFlags.NONE, 5000, None).unpack()[0]
    if not owner:
        report['reason'] = 'Desktop portal is unavailable'
        return report, 2
    if not args.expect:
        report.update(status='ready-for-interactive-probe', reason='Grant/deny must be exercised explicitly')
        return report, 2

    class Denied(Exception):
        def __init__(self, stage, code):
            self.stage, self.code = stage, code

    def call(obj, iface, method, value=None):
        return bus.call_sync(service, obj, iface, method, value, None, Gio.DBusCallFlags.NONE, 10000, None)

    def request(method, values, signature, options):
        token = 'inferintp0_' + uuid.uuid4().hex
        options = {**options, 'handle_token': GLib.Variant('s', token)}
        handle = base + '/request/' + bus.get_unique_name()[1:].replace('.', '_') + '/' + token
        loop, received = GLib.MainLoop(), []

        def response(_connection, _sender, _object, _interface, _signal, value, *_unused):
            received.append(value.unpack())
            loop.quit()

        subscription = bus.signal_subscribe(service, 'org.freedesktop.portal.Request', 'Response', handle, None, Gio.DBusSignalFlags.NONE, response)
        expired = [False]

        def timeout():
            expired[0] = True
            try:
                call(handle, 'org.freedesktop.portal.Request', 'Close')
            except Exception:
                pass
            finally:
                loop.quit()
            return False

        timer = GLib.timeout_add_seconds(180, timeout)
        try:
            reply = call(base, interface, method, GLib.Variant(signature, (*values, options)))
            if reply.unpack()[0] != handle:
                raise RuntimeError('Portal request handle did not match the owned request')
            if not received:
                loop.run()
            if not received:
                raise RuntimeError('Permission request timed out without user evidence')
            code, data = received[0]
            if code:
                raise Denied(method, code)
            return data
        finally:
            if not expired[0]:
                GLib.source_remove(timer)
            bus.signal_unsubscribe(subscription)

    session = None
    try:
        session_token = 'inferintp0_' + uuid.uuid4().hex
        created = request('CreateSession', (), '(a{sv})', {'session_handle_token': GLib.Variant('s', session_token)})
        session = created['session_handle']
        if hasattr(session, 'unpack'):
            session = session.unpack()
        expected_session = base + '/session/' + bus.get_unique_name()[1:].replace('.', '_') + '/' + session_token
        if session != expected_session:
            session = None
            raise RuntimeError('Portal session did not match the owned request')
        request('SelectDevices', (session,), '(oa{sv})', {'types': GLib.Variant('u', 3)})
        result = request('Start', (session, ''), '(osa{sv})', {})
        devices = result.get('devices', 0)
        if hasattr(devices, 'unpack'):
            devices = devices.unpack()
        if args.expect != 'grant' or devices & 3 != 3:
            raise RuntimeError('Requested pointer/keyboard grant was not obtained as expected')
        # Prove the method works while authorized before treating an error after
        # Close as revocation evidence. Zero delta causes no intentional movement.
        motion = GLib.Variant('(oa{sv}dd)', (session, {}, 0.0, 0.0))
        call(base, interface, 'NotifyPointerMotion', motion)
        call(session, 'org.freedesktop.portal.Session', 'Close')
        revoked = False
        try:
            call(base, interface, 'NotifyPointerMotion', motion)
        except GLib.Error as error:
            name = Gio.DBusError.get_remote_error(error)
            revoked = name in ['org.freedesktop.portal.Error.InvalidArgument', 'org.freedesktop.portal.Error.NotFound', 'org.freedesktop.portal.Error.PermissionDenied', 'org.freedesktop.DBus.Error.InvalidArgs', 'org.freedesktop.DBus.Error.UnknownObject', 'org.freedesktop.DBus.Error.AccessDenied']
            report['revocationError'] = name
        report.update(passed=revoked, status='passed' if revoked else 'revocation-unverified', grantedDevices=devices, authorizedZeroMotion=True, closedSessionRejected=revoked)
        return report, 0 if revoked else 1
    except Denied as error:
        valid = args.expect == 'deny' and error.stage == 'Start' and error.code == 1
        report.update(passed=valid, status='user-denial-observed' if valid else 'unexpected-portal-response', stage=error.stage, response=error.code)
        return report, 0 if valid else 1
    finally:
        if session:
            try:
                call(session, 'org.freedesktop.portal.Session', 'Close')
            except Exception:
                pass


if __name__ == '__main__':
    try:
        result, code = main()
    except Exception as error:
        result, code = {'schema': 'inferint.parity-portal-feasibility/1', 'passed': False, 'status': 'blocked-or-failed', 'reason': str(error)[:300]}, 1
    print(json.dumps(result, indent=2))
    sys.exit(code)
