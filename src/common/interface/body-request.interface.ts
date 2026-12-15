import type { RawBodyRequest } from "@nestjs/common";
import type { NodeRequest } from "@nestjs/platform-node";

export type BodyRequest = RawBodyRequest<NodeRequest>;
