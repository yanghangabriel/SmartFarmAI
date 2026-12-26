import {
  DEVICES_SUFFIX,
  GREENHOUSES_PATH,
  editDeviceSchema,
  managedDeviceSchema,
  managedDevicesSchema,
  registerDeviceSchema,
} from '@smartfarm/contracts';
import type { GreenhouseMembership, ManagedDevice } from '@smartfarm/contracts';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { requestApi } from '../../lib/api';
import { useApiQuery } from '../dashboard/use-api-query';

const inputClass =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2';
const actionClass =
  'rounded-md bg-emerald-900 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60';

function DeviceForm({
  device,
  path,
  token,
  onSaved,
  onCancel,
}: {
  device?: ManagedDevice;
  path: string;
  token: string;
  onSaved: (message: string) => void;
  onCancel?: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get('name') ?? '').trim();
    const enabled = fields.has('enabled');
    const body = device
      ? editDeviceSchema.safeParse({
          ...(name !== device.name && { name }),
          ...(enabled !== device.enabled && { enabled }),
        })
      : registerDeviceSchema.safeParse({
          name,
          enabled,
          mqttIdentity: fields.get('identity'),
        });

    if (!body.success) {
      setError(body.error.issues[0]?.message ?? 'Check the device details.');
      return;
    }

    setError('');
    setPending(true);
    try {
      await requestApi(path, token, managedDeviceSchema, {
        method: device ? 'PATCH' : 'POST',
        body: JSON.stringify(body.data),
      });
      if (!device) form.reset();
      onSaved(device ? 'Device updated.' : 'Device registered.');
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Could not save this device.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <label className="grid gap-1 text-sm font-medium">
        Device name
        <input
          name="name"
          className={inputClass}
          required
          maxLength={100}
          defaultValue={device?.name}
        />
      </label>
      {!device && (
        <label className="grid gap-1 text-sm font-medium">
          MQTT identity
          <input
            name="identity"
            className={inputClass}
            required
            maxLength={128}
            pattern="[A-Za-z0-9_\-]+"
            autoComplete="off"
          />
          <span className="text-xs font-normal text-stone-600">
            Use the identity assigned in the MQTT broker.
          </span>
        </label>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input
          name="enabled"
          type="checkbox"
          defaultChecked={device?.enabled ?? true}
        />
        Accept telemetry
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className={actionClass} disabled={pending}>
          {pending ? 'Saving…' : device ? 'Save changes' : 'Register device'}
        </button>
        {onCancel && (
          <button
            type="button"
            disabled={pending}
            onClick={onCancel}
            className="px-3 text-sm underline"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function DevicesPanel({
  greenhouse,
  token,
}: {
  greenhouse: GreenhouseMembership;
  token: string;
}) {
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<string>();
  const [notice, setNotice] = useState('');
  const path = `${GREENHOUSES_PATH}/${greenhouse.id}${DEVICES_SUFFIX}`;
  const result = useApiQuery(
    path,
    token,
    managedDevicesSchema,
    undefined,
    revision,
  );
  const canManage = greenhouse.role !== 'viewer';

  function saved(message: string) {
    setNotice(message);
    setEditing(undefined);
    setRevision((previous) => previous + 1);
  }

  return (
    <section
      aria-label="Device management"
      className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]"
    >
      <div>
        <h2 className="text-xl font-semibold">Devices</h2>
        {notice && (
          <p role="status" className="mt-2 text-sm text-emerald-900">
            {notice}
          </p>
        )}
        {!result && (
          <p role="status" className="mt-3">
            Loading devices…
          </p>
        )}
        {result?.error && (
          <p role="alert" className="mt-3 text-red-800">
            {result.error}
          </p>
        )}
        {result?.data?.length === 0 && (
          <p className="mt-3 text-stone-600">No devices are registered.</p>
        )}
        <ul className="mt-4 grid gap-3">
          {result?.data?.map((device) => (
            <li
              key={device.id}
              className="rounded-xl border border-stone-200 bg-white p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{device.name}</h3>
                  <p className="mt-1 break-all text-sm text-stone-600">
                    MQTT identity <code>{device.mqttIdentity}</code>
                  </p>
                </div>
                {canManage && editing !== device.id && (
                  <button
                    onClick={() => setEditing(device.id)}
                    type="button"
                    className="rounded-md border border-stone-300 px-3 py-2 text-sm hover:bg-stone-100"
                    aria-label={`Edit ${device.name}`}
                  >
                    Edit
                  </button>
                )}
              </div>
              <p className="mt-2 text-sm text-stone-600">
                {device.enabled ? 'Telemetry enabled' : 'Telemetry disabled'}
                {device.firmwareVersion &&
                  ` · Firmware ${device.firmwareVersion}`}
              </p>
              {editing === device.id && canManage && (
                <div className="mt-4 border-t border-stone-200 pt-4">
                  <DeviceForm
                    device={device}
                    path={`${path}/${device.id}`}
                    token={token}
                    onSaved={saved}
                    onCancel={() => setEditing(undefined)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      {canManage && (
        <aside className="rounded-xl border border-stone-200 bg-white p-5">
          <h3 className="mb-4 font-semibold">Register a device</h3>
          <DeviceForm path={path} token={token} onSaved={saved} />
        </aside>
      )}
    </section>
  );
}
