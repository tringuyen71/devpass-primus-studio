import { z } from "zod";

export const PrimusAttestationSchema = z.object({
  recipient: z.string().min(1).max(100),
  request: z.object({
    url: z.string().max(2048),
    header: z.string().max(8192),
    method: z.string().max(16),
    body: z.string().max(8192),
  }),
  reponseResolve: z
    .array(z.object({ keyName: z.string().max(200), parseType: z.string().max(32), parsePath: z.string().max(512) }))
    .max(50),
  data: z.string().max(20_000),
  attConditions: z.string().max(8192),
  timestamp: z.number().int().positive(),
  additionParams: z.string().max(4096),
  attestors: z.array(z.object({ attestorAddr: z.string().max(100), url: z.string().max(512) })).max(10),
  signatures: z.array(z.string().max(300)).min(1).max(10),
});
