FROM clamav/clamav:1.3

# Update virus definitions at build time for faster cold starts
RUN freshclam

EXPOSE 3310

CMD ["clamd", "--foreground"]
