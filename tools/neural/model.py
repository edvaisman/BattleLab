"""Training only. The browser uses the matching plain TypeScript forward pass."""
import torch
from torch import nn

H = 16
GROUP = 16
PLAN = 36
CONTEXT = 18


class General(nn.Module):
    def __init__(self):
        super().__init__()
        self.group = nn.Linear(GROUP, H)
        self.groupGate = nn.Linear(H, 1)
        self.plan = nn.Linear(PLAN, H)
        self.planGate = nn.Linear(H, 1)
        self.gru = nn.GRUCell(CONTEXT + 2 * H, H)
        self.actor = nn.Linear(H * 2, 32)
        self.logit = nn.Linear(32, 1)
        self.critic = nn.Sequential(nn.Linear(H, 32), nn.Tanh(), nn.Linear(32, 1))

    @staticmethod
    def pool(nodes, gate, mask):
        weights = gate(nodes).squeeze(-1).masked_fill(~mask, -torch.inf).softmax(-1)
        return (nodes * weights.unsqueeze(-1)).sum(1)

    def forward(self, context, groups, group_mask, plans, plan_mask, old):
        g = torch.tanh(self.group(groups))
        p = torch.tanh(self.plan(plans))
        x = torch.cat((context, self.pool(g, self.groupGate, group_mask),
                       self.pool(p, self.planGate, plan_mask)), dim=-1)
        h = self.gru(x, old)
        nodes = torch.cat((p, h.unsqueeze(1).expand_as(p)), -1)
        logits = self.logit(torch.tanh(self.actor(nodes))).squeeze(-1)
        return logits.masked_fill(~plan_mask, -torch.inf), self.critic(h).squeeze(-1), h

    @torch.no_grad()
    def export(self):
        def pack(weight, bias):
            return torch.cat((weight.flatten(), bias)).tolist()

        layers = {name: pack(layer.weight, layer.bias) for name, layer in self.named_children()
                  if isinstance(layer, nn.Linear)}
        layers['input'] = pack(self.gru.weight_ih, self.gru.bias_ih)
        layers['recurrent'] = pack(self.gru.weight_hh, self.gru.bias_hh)
        return dict(version=1, layers=layers)
