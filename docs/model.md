# Model notes

## Coordinates and items

θ has eight coordinates: romantic attraction to men, women and nonbinary
people; sexual attraction to the same three groups; and overall romantic
and sexual intensity. This is a fairly crude description of attraction.
It leaves out changes over time, differences in how people read the
questions and much of the variation in gender. The quiz doesn't ask for
your own gender.

The prior is N(0, I). The item parameters weren't fitted to participants. Standard normals put
the latent coordinates on a common scale. The likelihood
can still introduce dependencies between them.

For a graded item with slope vector a and ascending thresholds b, use
η = aᵀθ and

    P(Y ≥ k | θ) = σ(η − bₖ),   k = 1,…,K−1
    P(Y = k | θ) = P(Y ≥ k | θ) − P(Y ≥ k+1 | θ)

The implicit endpoint probabilities are one and zero. In the middle
categories the code factors the difference to avoid cancellation in the
tails. For thresholds L < R the mass between them is

    σ(η − L) σ(R − η) [1 − exp(L − R)].

For unordered alternatives it uses a softmax of aₖᵀθ + bₖ with the maximum
subtracted before exponentiation. Graded choices stay in order. Unordered
choices are shuffled, with the original option index kept for inference.
All informative likelihoods mix 92% of the item function with 8% uniform
across its K choices. This hand-set mixture keeps every choice possible
and limits how forcefully any one observation shifts the posterior. It is
also part of the predictive calculation for item selection.

Items assume conditional independence given θ. Related prompts can still
have residual dependence in practice. A skipped or unsure prompt contributes
no likelihood factor. The explicitly unscored intermission at prompt six
contributes none either. Predictive probability records how typical a
selected response was under the model immediately before it arrived.
An unexpected answer is just an answer. The engine doesn't try to decide
whether someone is telling the truth. Conflicting answers can move the
estimate or produce a concentrated compromise under the item model.

## Posterior and numerical integration

The initial 4,096 nodes are a randomly shifted Halton sequence in eight
dimensions, transformed to normals with Box–Muller. Each update adds the
observed log likelihood to the node’s log weight, then subtracts log-sum-exp.
For discrete quadrature weights wᵢ and item likelihood ℓᵢ:

    log wᵢ′ = log wᵢ + log ℓᵢ − logsumexpⱼ(log wⱼ + log ℓⱼ)

Posterior means, histograms and inverse CDFs are weighted sums over the grid.
The central 90% credible interval spans the weighted 5th and 95th
percentiles. The outer bins catch tails beyond the display limits. The
credible intervals quantify uncertainty conditional on this model and item
bank. They carry no guarantees about a person's identity or future answers.

    ESS = 1 / Σᵢ wᵢ²

ESS is a weight concentration diagnostic. If it falls below 96, the program
rebuilds the mesh with twice as many points up to 32,768. Half are standard
normal, half come from a diagonal Gaussian fitted to the current mesh
posterior. Its mean is clipped at ±2.5; scale is the weighted RMS distance from
that clipped mean, limited to 0.7–1.2 per axis.
The two components have separate deterministic shifts. If n is odd, the
weights of the components equal their actual proportions of the new mesh.
For mixture density q, each point starts at log p(θᵢ) − log q(θᵢ). With
the defensive prior component, p/q is bounded by its reciprocal mixture
fraction. The engine replays each observed likelihood on the new nodes and
normalizes again. An initial grid already at the cap can be rebuilt once at the same size.
Nerdmode and browser results flag low ESS at the cap. High ESS does not
guarantee adequate coverage of the posterior.

Nerdmode reports grid Shannon entropy, H(w) = −Σ wᵢ log₂ wᵢ. Its history
plot uses −KL(posterior ‖ prior) = −Σ wᵢ log₂(wᵢ / uᵢ), where u denotes
normalized prior weights on the current grid. This approximates the same
quantity after refinement; raw grid entropy does not.

## Choosing the next prompt

The opening prompt is fixed. After that, eligible informative items are
ranked by expected information gain apart from the one unscored
intermission, which is scheduled separately. Some follow-ups only enter the
pool after a particular parent receives an answer at or above its threshold.
Responses to previously asked items can be replayed on a new grid without
adding the item choices themselves as likelihood terms. The adaptive policy
already conditions on those answers.

For an eligible item q, p(a) = Σᵢ wᵢ p(a|θᵢ,q). The implementation uses
the mutual-information form of expected posterior entropy reduction:

    IG(q) = H(Θ) − Σₐ p(a) H(Θ | a,q)
          = H(p(A | q)) − Σᵢ wᵢ H(p(A | θᵢ,q))

The second form needs no hypothetical posterior reconstruction. Cached
likelihood rows and their conditional entropies make ranking cheap. The
ranked utility is IG minus 0.018 bits per prior prompt of the same family
(count capped at three), minus 0.04 times (reading effort − 1). A skip or
unsure answer consumes attention and counts toward the repetition penalty.
When ranking ties, bank order decides.

A manual result needs at least four informative answers. The ceiling is
16 shown prompts including skips and the intermission. Automatic convergence
requires at least ten informative answers, ESS ≥ 96, all eligible raw gains
below 0.19 bits and RMS movement of the coordinate means below 0.16 for
three consecutive model updates on the current grid size. If a session
ends with fewer than four informative answers it omits the index.

## Radar index

For each θ, take m = max of the six gender-specific coordinates after adding
0.30 times each one's matching romantic or sexual intensity. The index
function is 100 σ(m − 1). The displayed number is its posterior mean. The
interval is taken after transforming each node. We suppress the score before
four model responses because the maximum of six noisy prior coordinates
already has a nonzero expected value. Weakly constrained coordinates can
still influence the score, so read the shape and interval alongside it.

Permuting the three gender coordinates within either modality leaves this
function unchanged. A strong signal in one modality can produce a high
index regardless of the other modality. The score doesn't account for
geographic, cultural or individual variation. It isn't the probability of
being gay, bisexual, asexual or any other orientation.

## Parameter choices

No coefficient or stopping rule is empirically calibrated. The common
graded thresholds (−1.85, −0.65, 0.55, 1.75), item loadings, nominal biases,
effort ratings, follow-up gates and 8% uniform mixture are hand-set.
Matched gender-specific items share the same coefficients and response
scales; the paired wording is intentional. The extra decimal places in
some coefficients do not imply measurement precision.

The repetition and effort penalties and convergence cutoffs are selection
heuristics; the prompt counts are interaction limits. Grid size, ESS
cutoff, proposal clipping and the 29 display bins are numerical or
presentation settings, not psychometric estimates. The 10⁻¹⁵ floor in
Box–Muller avoids log(0); PRNG constants belong to SplitMix64, not the item
model. The radar transform's 0.30 coefficient and offset of 1 are arbitrary.
The synthetic profiles are illustrative inputs, not fitted populations.

Changing these values, even by rounding, can change the adaptive sequence
and posterior. They are retained until there is a reason to change them.

## Validation

Rust tests check the direct Bayes update, equality of the two IG forms,
threshold and softmax behavior on extreme inputs, uncertainty, sequencing,
and a replay at two quadrature sizes. Browser-module tests verify the Wasm
boundary and a seeded end-to-end session. Use the native CLI’s simulations
to reproduce checks on the synthetic profiles in model/profiles.json. Those
runs generate and fit from the same hand-set model. Fixed-profile interval
coverage can differ from prior-predictive coverage and measures neither
empirical calibration nor diagnostic accuracy.

The graded response model follows [Samejima’s monograph](https://www.psychometrika.org/journal/online/MN17.pdf).
For the expected-information criterion, see [Lindley, 1956](https://doi.org/10.1214/aoms/1177728069).
