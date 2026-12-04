# Desktop model switching

This source follow-up improves the desktop picker. Installed production remains
0.54.3 until a separately qualified app update is promoted.

In the desktop **Chat** view, choose a model from the model selector above the
conversation. The existing server selector lets you choose another connected
server where the environment's connection policy permits it. No settings dialog
or new conversation is required.

The current thread keeps its messages, sources, attachments, draft and project
link. The selected model becomes the shared primary model. The interface shows
switching and completion feedback, and prevents another send or model choice
while the selection is being saved. A failed selection reports the error.

An active response, project action, verification or native-state operation must
finish or stop before switching. The host checks again after awaiting voice
shutdown, so a concurrent operation cannot bypass this rule. Unresolved runtime
ownership still requires recovery; changing models does not clear it.

Voice capture and playback pause during a change. Start voice again when ready.
Saved native slot routing is cleared for the changed thread; the selected model
receives the retained conversation through the normal context preparation path.
A different context limit or capability set still applies. The old model's KV
state is not transferred to the new one.

Opening a desktop conversation now aligns the shared primary with that
conversation's available model. Startup follows the selected primary rather than
an unrelated newest conversation. Missing models remain explicit. A failed
selection save restores the prior in-memory choice as well as preserving disk state.

## Remote portal

Model selection is **desktop-only**. Portal model/server selectors are read-only
and the authenticated full-portal RPC catalog rejects model-selection requests.
The portal continues to follow the primary model chosen on the desktop. Other
idle remote conversations bind to that primary model on their next supported
request, as before; an active turn is not silently migrated.

## Loading and compatibility limits

The picker selects models already advertised by connected servers. It does not
download weights, launch arbitrary executables or add new server administration
permissions. A server that loads models on request may take time before the
first reply. Backend loading, unloading, resource admission and model support
remain subject to that server's existing integration. This change does not
establish a universal instantaneous weight-swap operation.

Speech, embedding and specialized vision model defaults are independent of the
primary chat model. They retain their existing routes and configuration.

The qualification report records actual desktop/portal UI checks, restart and
unit coverage. Physical phone or public-Funnel acceptance is separate.
