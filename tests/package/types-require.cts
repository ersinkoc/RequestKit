import requestkit = require('@oxog/requestkit')
import react = require('@oxog/requestkit/react')

const transport: requestkit.RequestTransport = (request) => fetch(request)
const provider = react.RequestProvider
const props: react.RequestProviderProps = {
  client: requestkit.createClient({ transport, redirect: 'manual' }),
  children: null,
}
export = { provider, props }
