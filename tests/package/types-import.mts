import { createClient, type RequestTransport } from '@oxog/requestkit'
import { RequestProvider, type RequestProviderProps } from '@oxog/requestkit/react'

const transport: RequestTransport = (request) => fetch(request)
export const provider = RequestProvider
export const props: RequestProviderProps = {
  client: createClient({ transport, redirect: 'manual' }),
  children: null,
}
