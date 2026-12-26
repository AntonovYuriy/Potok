package io.potok;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.StringHttpMessageConverter;
import org.springframework.web.client.RestClient;

import java.nio.charset.StandardCharsets;

/**
 * The few calls the integration tests make against a running app, on top of
 * {@link RestClient}. Spring marked TestRestTemplate and RestTemplate for
 * removal; this keeps the tests' call sites as they were. Like TestRestTemplate,
 * it never throws on 4xx/5xx: tests assert on the status themselves.
 */
public final class TestHttp {

    private final RestClient client;

    /** Relative URLs resolve against {@code baseUrl}. */
    public TestHttp(String baseUrl) {
        this(RestClient.builder().baseUrl(baseUrl));
    }

    /** Absolute URLs only. */
    public TestHttp() {
        this(RestClient.builder());
    }

    private TestHttp(RestClient.Builder builder) {
        this.client = builder
                // text bodies (YAML definitions, Cyrillic templates) go out as UTF-8,
                // not the converter's ISO-8859-1 default
                .configureMessageConverters(converters -> converters
                        .withStringConverter(new StringHttpMessageConverter(StandardCharsets.UTF_8)))
                .defaultStatusHandler(status -> true, (request, response) -> { })
                .build();
    }

    public <T> T getForObject(String url, Class<T> type, Object... uriVariables) {
        return getForEntity(url, type, uriVariables).getBody();
    }

    public <T> ResponseEntity<T> getForEntity(String url, Class<T> type, Object... uriVariables) {
        return client.get().uri(url, uriVariables).retrieve().toEntity(type);
    }

    public <T> T postForObject(String url, Object request, Class<T> type, Object... uriVariables) {
        return exchange(url, HttpMethod.POST, entity(request), type, uriVariables).getBody();
    }

    public void delete(String url, Object... uriVariables) {
        client.delete().uri(url, uriVariables).retrieve().toBodilessEntity();
    }

    public <T> ResponseEntity<T> exchange(String url, HttpMethod method, HttpEntity<?> entity,
                                          Class<T> type, Object... uriVariables) {
        return send(url, method, entity, uriVariables).toEntity(type);
    }

    public <T> ResponseEntity<T> exchange(String url, HttpMethod method, HttpEntity<?> entity,
                                          ParameterizedTypeReference<T> type, Object... uriVariables) {
        return send(url, method, entity, uriVariables).toEntity(type);
    }

    private RestClient.ResponseSpec send(String url, HttpMethod method, HttpEntity<?> entity,
                                         Object[] uriVariables) {
        RestClient.RequestBodySpec spec = client.method(method).uri(url, uriVariables);
        if (entity != null) {
            spec.headers(headers -> headers.addAll(entity.getHeaders()));
            if (entity.getBody() != null) {
                spec.body(entity.getBody());
            }
        }
        return spec.retrieve();
    }

    private static HttpEntity<?> entity(Object request) {
        if (request == null || request instanceof HttpEntity<?>) {
            return (HttpEntity<?>) request;
        }
        return new HttpEntity<>(request);
    }
}
