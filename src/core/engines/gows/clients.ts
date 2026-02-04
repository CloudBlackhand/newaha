import * as grpc from '@grpc/grpc-js';
import { messages } from '@waha/core/engines/gows/grpc/gows';

/** Must match gows MaxMessageSize (16 MB) to limit RAM; increase only if gows is configured for larger messages. */
const GRPC_MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

const grpcOptions = {
  'grpc.max_send_message_length': GRPC_MAX_MESSAGE_BYTES,
  'grpc.max_receive_message_length': GRPC_MAX_MESSAGE_BYTES,
};

export function BuildMessageServiceClient(
  address: string,
  credentials: grpc.ChannelCredentials,
): messages.MessageServiceClient {
  return new messages.MessageServiceClient(address, credentials, grpcOptions);
}

export function BuildEventStreamClient(
  address: string,
  credentials: grpc.ChannelCredentials,
): messages.EventStreamClient {
  return new messages.EventStreamClient(address, credentials, grpcOptions);
}
